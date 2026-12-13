import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const GRAPH_VERSION = "v27.0";
const POST_MESSAGE_MAX_CHARS = 110;
const POST_CALL_TO_ACTION = "🟢 𝗧𝗼𝗰𝗮 𝗹𝗮 𝗶𝗺𝗮𝗴𝗲𝗻 👇";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

type Json = Record<string, unknown>;
type Page = { id: string; name?: string; access_token?: string };

function reply(body: Json, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS });
}

async function readJson(response: Response): Promise<Json> {
  try {
    return await response.json() as Json;
  } catch {
    return {};
  }
}

const EXTERNAL_URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']+|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s<>"']*)?/gi;

const HTML_NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  agrave: "à", egrave: "è", igrave: "ì", ograve: "ò", ugrave: "ù",
  Agrave: "À", Egrave: "È", Igrave: "Ì", Ograve: "Ò", Ugrave: "Ù",
  acirc: "â", ecirc: "ê", icirc: "î", ocirc: "ô", ucirc: "û",
  Acirc: "Â", Ecirc: "Ê", Icirc: "Î", Ocirc: "Ô", Ucirc: "Û",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ",
  auml: "ä", euml: "ë", iuml: "ï", ouml: "ö", uuml: "ü", yuml: "ÿ",
  Auml: "Ä", Euml: "Ë", Iuml: "Ï", Ouml: "Ö", Uuml: "Ü", Yuml: "Ÿ",
  ntilde: "ñ", Ntilde: "Ñ", ccedil: "ç", Ccedil: "Ç",
  iexcl: "¡", iquest: "¿",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  mdash: "—", ndash: "–", hellip: "…", laquo: "«", raquo: "»",
  copy: "©", reg: "®", trade: "™", middot: "·", bull: "•",
};

function decodeHtmlEntitiesOnce(value: unknown): string {
  return String(value ?? "").replace(
    /&(?:#(x[0-9a-f]+|[0-9]+)|([a-z][a-z0-9]+));/gi,
    (entity, numeric: string | undefined, named: string | undefined) => {
      if (numeric) {
        const codePoint = numeric[0].toLowerCase() === "x"
          ? Number.parseInt(numeric.slice(1), 16)
          : Number.parseInt(numeric, 10);
        if (
          !Number.isInteger(codePoint) ||
          codePoint < 0 ||
          codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ) return entity;
        return String.fromCodePoint(codePoint);
      }
      return HTML_NAMED_ENTITIES[named] ?? HTML_NAMED_ENTITIES[named.toLowerCase()] ?? entity;
    },
  );
}

function truncateAtWord(value: string, maxChars: number): string {
  const characters = Array.from(value);
  if (characters.length <= maxChars) return value;

  const visible = characters.slice(0, maxChars);
  const lastSpace = visible.lastIndexOf(" ");
  const cutAt = lastSpace > 0 ? lastSpace : visible.length;
  return visible.slice(0, cutAt).join("").trimEnd() + "…";
}

function cleanPostText(value: unknown): string {
  return String(value ?? "")
    .replace(EXTERNAL_URL_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s|,;:—–-]+$/g, "");
}

function metaMessage(payload: Json, secrets: string[], httpStatus: number): string {
  const error = (payload.error && typeof payload.error === "object"
    ? payload.error
    : {}) as Json;
  let message = typeof error.message === "string"
    ? error.message
    : `Meta respondió HTTP ${httpStatus}.`;
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[oculto]");
  }
  message = message
    .replace(/access_token\s*[=:]\s*[^&\s"'<>]+/gi, "access_token=[oculto]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/https?:\/\/\S+/gi, "[URL omitida]")
    .trim();
  return message.slice(0, 240) || `Meta respondió HTTP ${httpStatus}.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ ok: false, error: "METODO_NO_PERMITIDO" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return reply({ ok: false, error: "CONFIGURACION_INTERNA", mensaje: "Falta la configuración interna de Supabase." }, 500);
  }

  const authorization = req.headers.get("Authorization") ?? "";
  const jwt = authorization.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  if (!jwt) return reply({ ok: false, error: "NO_AUTENTICADO", mensaje: "Inicia sesión para continuar." }, 401);

  const db = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await db.auth.getUser(jwt);
  const user = userData?.user;
  if (userError || !user) {
    return reply({ ok: false, error: "NO_AUTENTICADO", mensaje: "La sesión no es válida o ha expirado." }, 401);
  }

  // La autorización replica es_admin(): auth.uid() debe existir en public.admins.user_id.
  const { data: adminRow, error: adminError } = await db
    .from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminError || !adminRow) {
    return reply({ ok: false, error: "NO_AUTORIZADO", mensaje: "Acceso exclusivo para administradores." }, 403);
  }

  let body: Json = {};
  try {
    body = await req.json() as Json;
  } catch {
    return reply({ ok: false, error: "SOLICITUD_INVALIDA", mensaje: "Envía un JSON válido." }, 400);
  }

  if (body.accion === "listar") {
    const { data, error } = await db
      .from("zronox_cola")
      .select("id,post_id,estado,fb_post_id,error,intentos,created_at,publicado_at")
      .order("created_at", { ascending: false })
      .limit(10);
    if (error) {
      return reply({ ok: false, error: "COLA_NO_DISPONIBLE", mensaje: "No se pudo consultar la cola de publicación." }, 500);
    }
    return reply({ ok: true, entradas: data ?? [] });
  }

  const postId = typeof body.post_id === "string" || typeof body.post_id === "number"
    ? String(body.post_id).trim()
    : "";
  if (!/^\d{1,18}$/.test(postId) || /^0+$/.test(postId)) {
    return reply({ ok: false, error: "POST_ID_INVALIDO", mensaje: "ID de post inválido." }, 400);
  }

  const { data: config, error: configError } = await db
    .from("zronox_config")
    .select("singleton,pagina_id,pausado")
    .eq("singleton", 1)
    .maybeSingle();
  if (configError || !config) {
    return reply({ ok: false, error: "CONFIG_NO_DISPONIBLE", mensaje: "No se encontró la configuración de ZRONOX." }, 500);
  }
  if (config.pausado === true) {
    return reply({ ok: false, error: "PUBLICACION_PAUSADA", mensaje: "La publicación de ZRONOX está pausada." }, 409);
  }

  const { data: post, error: postError } = await db
    .from("posts")
    .select("id,content,user_email,author_id")
    .eq("id", postId)
    .maybeSingle();
  if (postError || !post) {
    return reply({ ok: false, error: "POST_NO_ENCONTRADO", mensaje: "No existe ese post." }, 404);
  }

  let ownerEmail = typeof post.user_email === "string" ? post.user_email : "";
  if (post.author_id) {
    const { data: profile, error: profileError } = await db
      .from("profiles").select("user_email").eq("profile_id", post.author_id).maybeSingle();
    if (profileError) {
      return reply({ ok: false, error: "CUENTA_NO_VERIFICABLE", mensaje: "No se pudo verificar la cuenta autora." }, 500);
    }
    if (profile?.user_email) ownerEmail = profile.user_email;
  }
  if (!ownerEmail) {
    return reply({ ok: false, error: "CUENTA_NO_VERIFICABLE", mensaje: "No se pudo identificar la cuenta autora." }, 403);
  }

  const { data: activeAccount, error: accountError } = await db
    .from("zronox_cuentas")
    .select("user_email")
    .eq("user_email", ownerEmail)
    .eq("activa", true)
    .maybeSingle();
  if (accountError) {
    return reply({ ok: false, error: "CUENTA_NO_VERIFICABLE", mensaje: "No se pudo verificar si la cuenta está activa." }, 500);
  }
  if (!activeAccount) {
    return reply({ ok: false, error: "CUENTA_NO_ACTIVA", mensaje: "La cuenta autora del post no está activa en ZRONOX." }, 403);
  }

  const systemToken = (Deno.env.get("ZRONOX_META_TOKEN") ?? "").trim();
  if (!systemToken) {
    return reply({ ok: false, error: "SECRETO_FALTANTE", mensaje: "SECRETO_FALTANTE: no está configurado ZRONOX_META_TOKEN en Edge Functions." }, 500);
  }

  let queueId: number | null = null;
  const { data: existing, error: existingError } = await db
    .from("zronox_cola")
    .select("id,estado,intentos")
    .eq("post_id", postId)
    .maybeSingle();
  if (existingError) {
    return reply({ ok: false, error: "COLA_NO_DISPONIBLE", mensaje: "No se pudo comprobar si el post ya fue procesado." }, 500);
  }
  if (existing?.estado === "publicado") {
    return reply({ ok: false, error: "POST_YA_PUBLICADO", mensaje: "Este post ya fue publicado en Facebook." }, 409);
  }
  if (existing?.estado === "pendiente") {
    return reply({ ok: false, error: "PUBLICACION_EN_CURSO", mensaje: "Este post ya tiene una publicación en curso." }, 409);
  }

  if (existing?.id) {
    const { data: claimed, error: claimError } = await db
      .from("zronox_cola")
      .update({ estado: "pendiente", error: null, intentos: Number(existing.intentos ?? 0) + 1 })
      .eq("id", existing.id)
      .eq("estado", "fallido")
      .select("id")
      .maybeSingle();
    if (claimError || !claimed) {
      return reply({ ok: false, error: "PUBLICACION_EN_CURSO", mensaje: "El post ya está siendo procesado." }, 409);
    }
    queueId = Number(claimed.id);
  } else {
    const { data: inserted, error: insertError } = await db
      .from("zronox_cola")
      .insert({ post_id: postId, estado: "pendiente", intentos: 1 })
      .select("id")
      .single();
    if (insertError || !inserted) {
      const { data: raced } = await db.from("zronox_cola")
        .select("estado").eq("post_id", postId).maybeSingle();
      const duplicate = raced?.estado === "publicado";
      return reply({
        ok: false,
        error: duplicate ? "POST_YA_PUBLICADO" : "PUBLICACION_EN_CURSO",
        mensaje: duplicate ? "Este post ya fue publicado en Facebook." : "Este post ya tiene una publicación en curso.",
      }, 409);
    }
    queueId = Number(inserted.id);
  }

  const fail = async (code: string, message: string, status = 502) => {
    if (queueId !== null) {
      await db.from("zronox_cola")
        .update({ estado: "fallido", error: `${code}: ${message}` })
        .eq("id", queueId);
    }
    return reply({ ok: false, error: code, mensaje: message }, status);
  };

  try {
    const accountsUrl = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/me/accounts`);
    accountsUrl.searchParams.set("fields", "id,name,access_token");
    accountsUrl.searchParams.set("access_token", systemToken);
    const accountsResponse = await fetch(accountsUrl, { method: "GET" });
    const accountsJson = await readJson(accountsResponse);
    if (!accountsResponse.ok || !Array.isArray(accountsJson.data)) {
      return await fail("META_ERROR", metaMessage(accountsJson, [systemToken], accountsResponse.status));
    }

    const pages = accountsJson.data as Page[];
    const configuredPageId = String(config.pagina_id ?? "").trim();
    let page: Page | undefined;
    if (configuredPageId) {
      page = pages.find((item) => String(item.id) === configuredPageId);
    } else {
      page = pages.find((item) => String(item.name ?? "").trim().toLocaleLowerCase() === "merk atik")
        ?? pages.find((item) => String(item.name ?? "").trim().toLocaleLowerCase() === "merkatik");
      if (page?.id) {
        const { error: savePageError } = await db
          .from("zronox_config")
          .update({ pagina_id: String(page.id) })
          .eq("singleton", 1);
        if (savePageError) {
          return await fail("CONFIG_NO_GUARDADA", "Se encontró Merkatik, pero no se pudo guardar el ID de la Página.");
        }
      }
    }

    if (!page?.id) {
      return await fail("PAGINA_NO_ASIGNADA", "PAGINA_NO_ASIGNADA: Merkatik no aparece entre las Páginas disponibles para el usuario de sistema.", 403);
    }
    const pageToken = String(page.access_token ?? "").trim();
    if (!pageToken) {
      return await fail("TOKEN_PAGINA_NO_DISPONIBLE", "Meta no entregó un token de acceso para la Página seleccionada.", 502);
    }

    const decodedText = decodeHtmlEntitiesOnce(post.content);
    const cleanText = cleanPostText(decodedText);
    const shortenedText = truncateAtWord(cleanText, POST_MESSAGE_MAX_CHARS);
    const message = [shortenedText, POST_CALL_TO_ACTION].filter(Boolean).join("\n\n");
    const link = `https://tunetfy.com/p/${postId}?src=fb`;
    const form = new URLSearchParams();
    form.set("message", message);
    form.set("link", link);
    form.set("access_token", pageToken);

    const publishResponse = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(String(page.id))}/feed`,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() },
    );
    const publishJson = await readJson(publishResponse);
    if (!publishResponse.ok || typeof publishJson.id !== "string") {
      const summary = metaMessage(publishJson, [systemToken, pageToken], publishResponse.status);
      return await fail("META_ERROR", summary, 502);
    }

    const { error: savePostError } = await db.from("zronox_cola")
      .update({
        estado: "publicado",
        fb_post_id: publishJson.id,
        error: null,
        publicado_at: new Date().toISOString(),
      })
      .eq("id", queueId);
    if (savePostError) {
      await db.from("zronox_cola").update({
        estado: "fallido",
        fb_post_id: publishJson.id,
        error: "META_PUBLICADO: Meta aceptó el post, pero Supabase no pudo confirmar el estado.",
      }).eq("id", queueId);
      return reply({
        ok: false,
        error: "META_PUBLICADO_PERSISTENCIA_PENDIENTE",
        mensaje: "Meta aceptó la publicación, pero no se pudo confirmar su estado en la cola. No repitas todavía.",
        fb_post_id: publishJson.id,
      }, 500);
    }

    return reply({ ok: true, estado: "publicado", fb_post_id: publishJson.id, pagina_id: page.id });
  } catch {
    return await fail("ERROR_INTERNO_PUBLICACION", "No se pudo completar la comunicación con Meta. Revisa la conexión y vuelve a intentarlo.", 502);
  }
});
