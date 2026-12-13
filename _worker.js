const SUPABASE_URL = "https://aiymadawznadvavzspxj.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fL7vTXJ4NLhC2CJs9nPVAg_fvzWbfCY";
const DEFAULT_OG_IMAGE = "https://tunetfy.com/assets/og-tunetfy.jpg";
const POST_CARD_CALL_TO_ACTION = "🟢 𝗧𝗼𝗰𝗮 𝗹𝗮 𝗶𝗺𝗮𝗴𝗲𝗻 👆";

function cleanPostText(value) {
  return String(value ?? "")
    .replace(/(?:https?:\/\/|www\.)[^\s<>"']+|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s|,;:—–-]+$/g, "");
}

function truncateAccountName(value, maxChars = 25) {
  const characters = Array.from(String(value ?? ""));
  if (characters.length <= maxChars) return characters.join("");
  return characters.slice(0, maxChars).join("").trimEnd() + "…";
}


function decodeHtmlEntitiesOnce(value) {
  const named = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    iexcl: "¡", iquest: "¿", cent: "¢", pound: "£", yen: "¥", euro: "€",
    copy: "©", reg: "®", trade: "™", mdash: "—", ndash: "–", hellip: "…",
    lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•",
    aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
    Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
    agrave: "à", egrave: "è", igrave: "ì", ograve: "ò", ugrave: "ù",
    atilde: "ã", otilde: "õ", ntilde: "ñ", Ntilde: "Ñ",
    uml: "¨", auml: "ä", euml: "ë", iuml: "ï", ouml: "ö", uuml: "ü",
    Auml: "Ä", Euml: "Ë", Iuml: "Ï", Ouml: "Ö", Uuml: "Ü",
    ccedil: "ç", Ccedil: "Ç", szlig: "ß",
  };
  return String(value ?? "").replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z][a-z0-9]+);/gi, (entity, code) => {
    if (code[0] !== "#") return Object.prototype.hasOwnProperty.call(named, code) ? named[code] : entity;
    const hex = code[1]?.toLowerCase() === "x";
    const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(point) || point <= 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return "�";
    try { return String.fromCodePoint(point); } catch { return "\\uFFFD"; }
  });
}

function escapeHtml(value) {
  const entities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
}

function safeImageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const parsed = new URL(value.trim().replace(/&amp;/gi, "&"));
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function notFound() {
  const html = [
    "<!doctype html>",
    '<html lang="es"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">',
    "<title>Publicación no disponible | TuNetFy</title>",
    "<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#f8fafc}main{max-width:32rem;padding:2rem;text-align:center}a{display:inline-block;margin-top:1rem;padding:.75rem 1.2rem;border-radius:.65rem;background:#2563eb;color:#fff;text-decoration:none}</style>",
    '</head><body><main><h1>Publicación no disponible</h1>',
    "<p>El enlace no existe o esta cuenta no tiene publicaciones públicas activadas.</p>",
    '<a href="/">Ir a TuNetFy</a></main></body></html>',
  ].join("\n");
  return new Response(html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

function renderPost(post, id) {
  const title = String(post.user_name || "TuNetFy");
  const cardTitle = truncateAccountName(title) + " - " + POST_CARD_CALL_TO_ACTION;
  const decodedContent = decodeHtmlEntitiesOnce(post.content);
  const cleanedContent = cleanPostText(decodedContent);
  const content = cleanedContent || title;
  const description = Array.from(content).slice(0, 200).join("");
  const image = safeImageUrl(post.image_url)
    || safeImageUrl(post.avatar_url)
    || DEFAULT_OG_IMAGE;
  const canonicalUrl = "https://tunetfy.com/p/" + id;
  const createdAt = typeof post.created_at === "string" ? post.created_at : "";
  let dateLabel = "";
  if (createdAt) {
    const date = new Date(createdAt);
    if (!Number.isNaN(date.getTime())) {
      dateLabel = date.toLocaleString("es-DO", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "America/Santo_Domingo",
      });
    }
  }

  const dateHtml = dateLabel
    ? '<time datetime="' + escapeHtml(createdAt) + '">' + escapeHtml(dateLabel) + "</time>"
    : "";

  return [
    "<!doctype html>",
    '<html lang="es"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="index, follow">',
    "<title>" + escapeHtml(title) + " | TuNetFy</title>",
    '<meta name="description" content="' + escapeHtml(description) + '">',
    '<meta property="og:type" content="article">',
    '<meta property="og:title" content="' + escapeHtml(cardTitle) + '">',
    '<meta property="og:description" content="' + escapeHtml(description) + '">',
    '<meta property="og:image" content="' + escapeHtml(image) + '">',
    '<meta property="og:url" content="' + escapeHtml(canonicalUrl) + '">',
    '<link rel="canonical" href="' + escapeHtml(canonicalUrl) + '">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeHtml(cardTitle) + '">',
    '<meta name="twitter:description" content="' + escapeHtml(description) + '">',
    '<meta name="twitter:image" content="' + escapeHtml(image) + '">',
    "<style>*{box-sizing:border-box}body{font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;margin:0;min-height:100vh;background:#0b1220;color:#e5e7eb}main{width:min(100% - 2rem,46rem);margin:3rem auto}article{padding:1.5rem;border:1px solid #263244;border-radius:1rem;background:#111b2b;box-shadow:0 12px 36px #0005}h1{margin:0;font-size:1.25rem;color:#fff}time{display:block;margin-top:.4rem;color:#94a3b8;font-size:.85rem}.post-body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7;margin:1.5rem 0 0}.cta{display:inline-block;margin-top:1.25rem;padding:.8rem 1.2rem;border-radius:.7rem;background:#2563eb;color:#fff;text-decoration:none;font-weight:650}</style>",
    '<script>location.replace("/invitado.html?id=' + encodeURIComponent(id) + '" + window.location.search);</script>',
    "</head><body><main><article>",
    "<h1>" + escapeHtml(title) + "</h1>",
    dateHtml,
    '<p class="post-body">' + escapeHtml(content) + "</p>",
    "</article><a class=\"cta\" href=\"https://tunetfy.com/\">Ver más en TuNetFy</a>",
    '<noscript><p><a href="https://tunetfy.com/invitado.html?id=' + encodeURIComponent(id) + escapeHtml(new URLSearchParams(new URLSearchParams()).toString()) + '">Continuar a la publicación en TuNetFy</a></p></noscript>',
    "</main></body></html>",
  ].join("\n");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/p/")) {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { "Allow": "GET, HEAD", "Cache-Control": "no-store" },
      });
    }

    const match = /^\/p\/([0-9]{1,19})\/?$/.exec(url.pathname);
    if (!match || /^0+$/.test(match[1])) return notFound();
    const id = match[1];

    try {
      const response = await fetch(SUPABASE_URL + "/rest/v1/rpc/zronox_post_publico", {
        method: "POST",
        headers: {
          "apikey": SUPABASE_PUBLISHABLE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ p_id: id }),
      });

      if (!response.ok) return notFound();
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length !== 1) return notFound();

      const html = renderPost(rows[0], id);
      return new Response(request.method === "HEAD" ? null : html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
        },
      });
    } catch {
      return notFound();
    }
  },
};
