import { adminApi, log } from '../../_lib/auth.js';
import { json, readJson } from '../../_lib/util.js';
import { verifyPath } from '../../_lib/certs.js';
import { renderEmail } from '../../../public/admin/certificate-email.mjs';

export const onRequest = adminApi('edit', async ({ request, env, me }) => {
  if (request.method !== 'POST') return json({ error: 'Chỉ hỗ trợ POST.' }, 405);
  if (!env.RESEND_API_KEY || !env.CERT_EMAIL_FROM) return json({ error: 'Chưa cấu hình dịch vụ gửi email.' }, 503);
  const { id, to, subject, message, token } = await readJson(request) || {};
  if (!Number.isSafeInteger(id) || typeof to !== 'string' || to.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to)
    || typeof subject !== 'string' || !subject.trim() || subject.length > 180 || /[\r\n]/.test(subject)
    || typeof message !== 'string' || !message.trim() || message.length > 3000 || !/^[a-f0-9-]{36}$/i.test(token || '')) {
    return json({ error: 'Kiểm tra địa chỉ nhận, tiêu đề và nội dung thư.' }, 400);
  }
  const cert = await env.DB.prepare('SELECT code,sig,name,campaign_name,status FROM certificates WHERE id=?').bind(id).first();
  if (!cert || cert.status !== 'valid') return json({ error: 'Giấy đã thu hồi hoặc không còn tồn tại.' }, 409);
  const content = renderEmail({ ...cert, url: verifyPath(cert) }, subject, message);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'cert-' + id + '-' + token },
    body: JSON.stringify({ from: 'Fly To Sky <' + env.CERT_EMAIL_FROM + '>', to: [to], subject, ...content }),
  });
  if (!response.ok) return json({ error: 'Dịch vụ gửi thư trả lỗi (' + response.status + ').' }, 502);
  await log(env, me, 'gửi email giấy ' + cert.code);
  return json({ ok: true });
});
