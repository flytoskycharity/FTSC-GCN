const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const defaultSubject = 'Giấy chứng nhận của bạn từ Fly To Sky';
export const defaultMessage = 'Cảm ơn bạn đã đồng hành cùng Fly To Sky. Bạn có thể xem giấy chứng nhận của mình qua đường dẫn bên dưới.';

export function renderEmail(cert, subject, message) {
  const url = 'https://certificates.flytoskycharity.vn' + cert.url;
  const greeting = 'Xin chào ' + cert.name + ',';
  const text = [greeting, message, cert.campaign_name, 'Mã giấy: ' + cert.code, 'Xem giấy chứng nhận: ' + url, 'Fly To Sky'].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="vi"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;padding:24px 12px;background:#eff4fa;font:16px/1.6 Arial,sans-serif;color:#14274b">
  <table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:white;border-radius:16px;overflow:hidden">
  <tr><td style="padding:18px 28px;background:#081b56;color:white;font-size:20px"><strong>Fly To Sky</strong></td></tr>
  <tr><td style="padding:24px 28px"><h1 style="font-size:24px;line-height:1.3;margin:0 0 20px">${escape(subject)}</h1><p>${escape(greeting)}</p><p>${escape(message).replace(/\n/g,'<br>')}</p>
  <p style="padding:14px;background:#f0f5ff;border-radius:10px">${cert.campaign_name ? escape(cert.campaign_name) + '<br>' : ''}Mã giấy: <strong>${escape(cert.code)}</strong></p>
  <a href="${escape(url)}" style="display:inline-block;background:#145ad5;color:white;text-decoration:none;font-weight:bold;border-radius:8px;padding:12px 18px">Xem giấy chứng nhận</a>
  <p style="font-size:13px;color:#54627a;margin-top:24px">Bạn cũng có thể mở liên kết sau:<br><a style="overflow-wrap:anywhere;color:#145ad5" href="${escape(url)}">${escape(url)}</a></p></td></tr></table></body></html>`;
  return { html, text };
}
