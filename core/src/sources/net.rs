use super::*;
use reqwest::{
    blocking::Client,
    header::{CONTENT_TYPE, LOCATION},
    redirect::Policy,
};
use std::{
    net::{IpAddr, ToSocketAddrs},
    time::Duration,
};

pub(super) fn decode(bytes: &[u8], header: &str) -> String {
    if let Some((enc, n)) = encoding_rs::Encoding::for_bom(bytes) {
        return enc.decode(&bytes[n..]).0.into_owned();
    }
    let lower = header.to_ascii_lowercase();
    if let Some((_, label)) = lower.split_once("charset=")
        && let Some(enc) = encoding_rs::Encoding::for_label(
            label
                .split(';')
                .next()
                .unwrap_or_default()
                .trim_matches(['"', ' ', '\''])
                .as_bytes(),
        )
    {
        return enc.decode(bytes).0.into_owned();
    }
    std::str::from_utf8(bytes)
        .map(str::to_owned)
        .unwrap_or_else(|_| encoding_rs::GB18030.decode(bytes).0.into_owned())
}

pub(super) fn public_ip(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(v.is_loopback()
                || v.is_private()
                || v.is_link_local()
                || v.is_documentation()
                || a == 0
                || a >= 224
                || (a == 100 && (64..=127).contains(&b))
                || (a == 198 && (18..=19).contains(&b))
                || (a == 192 && ((b == 0 && c == 0) || (b == 88 && c == 99))))
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            a & 0xe000 == 0x2000 && !(a == 0x2001 && (b < 0x200 || b == 0xdb8)) && a != 0x2002
        }
    }
}
pub(super) fn allowed(site: &Url, target: &Url) -> bool {
    site.origin() == target.origin()
        || (site.host() == target.host()
            && site.scheme() == "http"
            && target.scheme() == "https"
            && site.port().is_none()
            && target.port().is_none())
}

// A new client pins the checked DNS answers on every hop. No ambient
// authentication, cookies, user headers or redirects to private addresses.
pub(super) fn get(url: Url, limit: usize, site: Option<&Url>) -> Result<(Url, String)> {
    let (url, data, header) = fetch(url, limit, site, Duration::from_secs(15))?;
    Ok((url, decode(&data, &header)))
}

pub(super) fn fetch(
    mut url: Url,
    limit: usize,
    site: Option<&Url>,
    timeout: Duration,
) -> Result<(Url, Vec<u8>, String)> {
    for _ in 0..5 {
        url = address(url.as_str())?;
        if let Some(base) = site {
            ensure!(
                allowed(base, &url),
                "书源跳转到了其他站点，当前只支持同站阅读"
            )
        }
        let host = url.host_str().context("缺少网站地址")?;
        let port = url.port_or_known_default().context("无效端口")?;
        let addrs: Vec<_> = match url.host().unwrap() {
            url::Host::Domain(name) => (name, port)
                .to_socket_addrs()
                .context("无法解析网站域名")?
                .collect(),
            url::Host::Ipv4(ip) => vec![(ip, port).into()],
            url::Host::Ipv6(ip) => vec![(ip, port).into()],
        };
        ensure!(
            !addrs.is_empty() && addrs.iter().all(|s| public_ip(s.ip())),
            "仅支持公网地址"
        );
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .user_agent(concat!("LumenReader/", env!("CARGO_PKG_VERSION")))
            .resolve_to_addrs(host, &addrs)
            .connect_timeout(Duration::from_secs(6))
            .timeout(timeout)
            .build()?;
        let response = client
            .get(url.clone())
            .send()
            .map_err(|e| e.without_url())
            .context("连接失败，请检查网址与网络")?;
        if response.status().is_redirection() {
            let next = url.join(
                response
                    .headers()
                    .get(LOCATION)
                    .context("缺少重定向地址")?
                    .to_str()?,
            )?;
            ensure!(
                url.scheme() != "https" || next.scheme() == "https",
                "已阻止降级到 HTTP"
            );
            ensure!(next != url, "站点要求浏览器验证或发生循环跳转");
            url = next;
            continue;
        }
        ensure!(
            response.status().is_success(),
            "网站响应错误 · HTTP {}",
            response.status().as_u16()
        );
        let header = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_string();
        let mut data = vec![];
        response
            .take((limit + 1) as u64)
            .read_to_end(&mut data)
            .context("无法读取网站数据")?;
        ensure!(
            data.len() <= limit,
            "网络响应超过 {} MB",
            limit / 1024 / 1024
        );
        return Ok((url, data, header));
    }
    bail!("重定向次数过多")
}
