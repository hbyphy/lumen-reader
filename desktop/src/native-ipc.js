// Tauri's native message transport for the local window. Lumen sends JSON
// (including Channel.toJSON), never binary command bodies. Keep the per-run
// key inside the initializer, separate from the callable function's source.
(() => {
  const key = __INVOKE_KEY__;
  const send = window.ipc.postMessage.bind(window.ipc);
  const stringify = JSON.stringify;
  Object.defineProperty(window.__TAURI_INTERNALS__, "postMessage", {
    value({ cmd, callback, error, payload, options }) {
      send(
        stringify({
          cmd,
          callback,
          error,
          payload,
          options,
          __TAURI_INVOKE_KEY__: key,
        }),
      );
    },
  });
})();
