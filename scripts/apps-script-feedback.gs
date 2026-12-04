/**
 * Google Apps Script Web App for AI Studio & Gemini Power Suite Feedback
 *
 * Setup (takes ~2 minutes):
 * 1. Open https://script.google.com/ and create a New Project.
 * 2. Replace the default Code.gs content with this file.
 * 3. Click Deploy -> New deployment -> Select type: Web app.
 * 4. Execute as: "Me (reachmyk@gmail.com)" | Who has access: "Anyone".
 * 5. Click Deploy, authorize MailApp permission, and copy the Web App URL
 *    (looks like https://script.google.com/macros/s/.../exec).
 * 6. Paste that URL into FEEDBACK_CONFIG.endpointUrl in src/power-suite-core.js
 *    and run `node scripts/build.mjs`.
 */

const RECIPIENT_EMAIL = 'reachmyk@gmail.com';
const MAX_IMAGES = 10;

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({ ok: true, service: 'AI Studio & Gemini Power Suite Feedback' });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) {
      return jsonResponse_({ ok: false, error: 'Empty request body.' });
    }

    const payload = JSON.parse(raw);
    const kind = payload.type === 'bug' ? 'Bug' : 'Suggestion';
    const blocks = Array.isArray(payload.blocks) ? payload.blocks : [];
    const replyTo = typeof payload.replyTo === 'string' ? payload.replyTo.trim() : '';
    const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};

    const inlineImages = {};
    const htmlParts = [];
    const textParts = [];
    let imageCount = 0;

    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (!block || typeof block !== 'object') continue;

      if (block.kind === 'text') {
        const txt = String(block.value || '');
        if (!txt) continue;
        textParts.push(txt);
        htmlParts.push(
          '<div style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#111827;">' +
          escapeHtml_(txt) +
          '</div>'
        );
      } else if (block.kind === 'image' && imageCount < MAX_IMAGES) {
        const mime = /^image\/(png|jpeg|jpg|webp|gif)$/i.test(block.mimeType || '')
          ? block.mimeType
          : 'image/png';
        const b64 = String(block.dataBase64 || '');
        if (!b64) continue;

        imageCount++;
        const cid = 'fbimg_' + imageCount;
        const fileName = String(block.name || ('screenshot-' + imageCount + '.png')).replace(/[^\w.\-]/g, '_');
        inlineImages[cid] = Utilities.newBlob(Utilities.base64Decode(b64), mime, fileName);

        textParts.push('\n[Inline Image ' + imageCount + ': ' + fileName + ']\n');
        htmlParts.push(
          '<div style="margin:12px 0;">' +
          '<img src="cid:' + cid + '" alt="' + escapeHtml_(fileName) + '" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #e5e7eb;display:block;">' +
          '</div>'
        );
      }
    }

    if (textParts.join('').trim().length === 0 && imageCount === 0) {
      return jsonResponse_({ ok: false, error: 'Feedback message is empty.' });
    }

    const siteLabel = meta.scope === 'gemini' ? 'Gemini' : 'AI Studio';
    const version = meta.version ? 'v' + String(meta.version) : '';
    const subject = '[Power Suite ' + kind + '] ' + siteLabel + (version ? ' (' + version + ')' : '');

    const metaHtml =
      '<div style="margin-top:20px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-family:Arial,sans-serif;font-size:12px;color:#475569;">' +
      '<strong>Type:</strong> ' + escapeHtml_(kind) + '<br>' +
      '<strong>Site:</strong> ' + escapeHtml_(siteLabel) + '<br>' +
      (meta.version ? '<strong>Version:</strong> ' + escapeHtml_(meta.version) + '<br>' : '') +
      (meta.language ? '<strong>UI Language:</strong> ' + escapeHtml_(meta.language) + '<br>' : '') +
      (replyTo ? '<strong>Reply-To:</strong> ' + escapeHtml_(replyTo) + '<br>' : '') +
      (meta.url ? '<strong>Page:</strong> ' + escapeHtml_(meta.url) : '') +
      '</div>';

    const htmlBody =
      '<div style="max-width:680px;margin:0 auto;padding:16px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">' +
      '<h2 style="margin:0 0 12px;font-family:Arial,sans-serif;font-size:18px;color:#0f172a;">' +
      'AI Studio &amp; Gemini Power Suite — ' + escapeHtml_(kind) +
      '</h2>' +
      htmlParts.join('') +
      metaHtml +
      '</div>';

    const mailOptions = {
      to: RECIPIENT_EMAIL,
      subject: subject,
      body: textParts.join('\n') + '\n\n---\nType: ' + kind + (replyTo ? '\nReply-To: ' + replyTo : ''),
      htmlBody: htmlBody,
      inlineImages: inlineImages
    };

    if (replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) {
      mailOptions.replyTo = replyTo;
    }

    MailApp.sendEmail(mailOptions);
    return jsonResponse_({ ok: true });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}
