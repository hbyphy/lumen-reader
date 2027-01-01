// Optional macOS smoke test for the packaged app. Only operate on our own child processes.
// Run from the repository root with swift tests/window-frame.swift.
import AppKit
import ApplicationServices

struct Failure: Error { let message: String }

func waitFor<T>(_ read: () -> T?) throws -> T {
    for _ in 0..<100 {
        if let value = read() { return value }
        Thread.sleep(forTimeInterval: 0.05)
    }
    throw Failure(message: "Timed out waiting for Lumen Reader")
}

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?
    AXUIElementCopyAttributeValue(element, name as CFString, &result)
    return result
}

// Read the logical frame, not the animated bounds during the opening zoom.
func frame(_ window: AXUIElement) -> CGRect? {
    var rect = CGRect.zero
    guard let position = attribute(window, kAXPositionAttribute),
          let size = attribute(window, kAXSizeAttribute),
          AXValueGetValue(position as! AXValue, .cgPoint, &rect.origin),
          AXValueGetValue(size as! AXValue, .cgSize, &rect.size) else { return nil }
    return rect
}

func test() throws {
    guard AXIsProcessTrusted() else { throw Failure(message: "Test requires Accessibility access") }
    let files = FileManager.default
    let home = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try files.createDirectory(at: home, withIntermediateDirectories: false)
    defer { try? files.removeItem(at: home) }
    var saved: CGRect?
    for attempt in 0...2 {
        let child = Process()
        child.executableURL = URL(fileURLWithPath: "release/Lumen Reader.app/Contents/MacOS/lumen-reader")
        child.environment = ProcessInfo.processInfo.environment.merging(["LUMEN_HOME": home.path]) { _, new in new }
        try child.run()
        defer { if child.isRunning { child.terminate() } }
        let pid = child.processIdentifier
        let app = AXUIElementCreateApplication(pid)
        let window = try waitFor { (attribute(app, kAXWindowsAttribute) as? [AXUIElement])?.first }
        let current = try waitFor { frame(window) }
        if let saved, current != saved {
            throw Failure(message: "Expected \(saved), reopened at \(current)")
        }
        if attempt < 2 {
            var size = attempt == 0 ? CGSize(width: 848, height: 570) : CGSize(width: 916, height: 610)
            var point = attempt == 0 ? CGPoint(x: 88, y: 78) : CGPoint(x: 46, y: 63)
            guard AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString,
                    AXValueCreate(.cgSize, &size)!) == .success,
                  AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString,
                    AXValueCreate(.cgPoint, &point)!) == .success else {
                throw Failure(message: "Could not adjust test window")
            }
            saved = try waitFor {
                guard let updated = frame(window), updated.size != current.size,
                      updated.origin != current.origin else { return nil }
                return updated
            }
        }
        if attempt == 0 {
            guard let close = attribute(window, kAXCloseButtonAttribute),
                  AXUIElementPerformAction(close as! AXUIElement, kAXPressAction as CFString) == .success else {
                throw Failure(message: "Could not close test window")
            }
        } else if NSRunningApplication(processIdentifier: pid)?.terminate() != true {
            throw Failure(message: "Could not quit test app")
        }
        _ = try waitFor { child.isRunning ? nil : true }
        guard child.terminationStatus == 0 else { throw Failure(message: "Unexpected app exit") }
    }
    print("PASS · restored window size and position after close and quit")
}

do { try test() } catch { print(error); exit(1) }
