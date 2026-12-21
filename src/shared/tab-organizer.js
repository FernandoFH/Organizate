/**
 * Smart local URL canonicalization, deduplication, and vertical interest classifier.
 * 100% offline, deterministic, zero external calls.
 */

import { extractDomain, normalizeUrl, uid } from "./utils.js";

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "yclid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "mkt_tok",
  "vero_id",
  "_hsenc",
  "_hsmi",
  "hsctatracking",
  "ref",
  "ref_src",
  "ref_url",
  "si",
  "spm",
  "feature",
  "trk",
  "trkcampaign",
  "cid",
]);

/**
 * Normalizes a web URL into a canonical comparison key so subtle variants
 * (http vs https, www., trailing slash, utm_* tracking params, anchor hashes,
 * query param ordering, host case) are accurately detected as duplicates.
 */
export function canonicalizeUrl(rawUrl) {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return "";

  try {
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const port =
      u.port &&
      !((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443"))
        ? `:${u.port}`
        : "";

    // Collapse repeated slashes and remove trailing slash (except empty root)
    let pathname = u.pathname.replace(/\/{2,}/g, "/");
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }
    if (pathname === "/") pathname = "";

    // Filter out tracking params and sort remaining query params deterministically
    const keptParams = [];
    for (const [k, v] of u.searchParams.entries()) {
      const lower = k.toLowerCase();
      if (lower.startsWith("utm_") || TRACKING_PARAMS.has(lower)) continue;
      // Preserve YouTube timestamp `t`? Only drop `t` on social shares; keep `v` & `list` always.
      keptParams.push([k, v]);
    }
    keptParams.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    const search =
      keptParams.length > 0
        ? `?${keptParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`
        : "";

    // Keep SPA hash routes (#/... or #!...) but ignore document section anchors (#comments)
    const hash = u.hash && /^#[/!]/.test(u.hash) ? u.hash.replace(/\/$/, "") : "";

    return `${host}${port}${pathname}${search}${hash}`;
  } catch {
    return normalized.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  }
}

/**
 * Scores how informative a saved tab title is (prefers descriptive titles over raw URLs/domains).
 */
function titleQualityScore(tab) {
  const title = String(tab?.title || "").trim();
  if (!title) return 0;
  const domain = extractDomain(tab?.url || "");
  if (title.toLowerCase() === String(tab?.url || "").trim().toLowerCase()) return 1;
  if (domain && title.toLowerCase() === domain) return 2;
  return 10 + Math.min(title.length, 80);
}

/**
 * Scans all groups and identifies duplicate tabs using canonical URL matching.
 * Prioritizes keeping tabs already placed in curated groups over `grp_inbox`,
 * and prefers richer titles when deduplicating within the same priority tier.
 */
export function findDuplicateTabs(groups = []) {
  const orderedGroups = [
    ...groups.filter((g) => g.id !== "grp_inbox"),
    ...groups.filter((g) => g.id === "grp_inbox"),
  ];

  const keptByKey = new Map(); // canonicalKey -> { tab, group, isInbox, score }
  const duplicateTabs = new WeakSet();
  const duplicateIds = new Set();
  const details = [];

  for (const group of orderedGroups) {
    const isInbox = group.id === "grp_inbox";
    for (const tab of group.tabs || []) {
      const key = canonicalizeUrl(tab.url);
      if (!key) continue;

      const existing = keptByKey.get(key);
      if (!existing) {
        keptByKey.set(key, { tab, group, isInbox, score: titleQualityScore(tab) });
        continue;
      }

      // If both are in the same tier (both curated or both inbox) and the new one has a much better title,
      // swap which one we keep so the user retains the cleanest title.
      const newScore = titleQualityScore(tab);
      if (existing.isInbox === isInbox && newScore > existing.score + 5) {
        duplicateTabs.add(existing.tab);
        if (existing.tab.id) duplicateIds.add(existing.tab.id);
        details.push({
          tab: existing.tab,
          groupId: existing.group.id,
          groupName: existing.group.name,
          keptInGroupName: group.name,
        });
        keptByKey.set(key, { tab, group, isInbox, score: newScore });
      } else {
        duplicateTabs.add(tab);
        if (tab.id) duplicateIds.add(tab.id);
        details.push({
          tab,
          groupId: group.id,
          groupName: group.name,
          keptInGroupName: existing.group.name,
        });
      }
    }
  }

  return {
    totalDuplicates: details.length,
    duplicateIds,
    duplicateTabs,
    details,
  };
}

/**
 * Removes all duplicate tabs across groups and returns the cleaned groups array.
 */
export function deduplicateGroups(groups = []) {
  const { duplicateTabs, details } = findDuplicateTabs(groups);
  if (details.length === 0) {
    return { groups, removedCount: 0, details: [] };
  }

  const cleaned = groups.map((g) => ({
    ...g,
    tabs: (g.tabs || []).filter((t) => !duplicateTabs.has(t)),
  }));

  return {
    groups: cleaned,
    removedCount: details.length,
    details,
  };
}

/**
 * Vertical interest taxonomy for intelligent local tab grouping.
 * Each vertical combines high-signal domains + Spanish/English keywords.
 */
export const VERTICAL_TAXONOMY = [
  {
    id: "ai_llm",
    name: "IA y LLMs",
    color: "lavender",
    aliases: ["ia", "ai", "inteligencia artificial", "llms", "ia y llms"],
    domains: [
      "openai.com",
      "chatgpt.com",
      "claude.ai",
      "anthropic.com",
      "gemini.google.com",
      "aistudio.google.com",
      "deepmind.google",
      "notebooklm.google.com",
      "perplexity.ai",
      "huggingface.co",
      "replicate.com",
      "midjourney.com",
      "runwayml.com",
      "elevenlabs.io",
      "cursor.com",
      "cursor.sh",
      "v0.dev",
      "bolt.new",
      "lovable.dev",
      "poe.com",
      "groq.com",
      "mistral.ai",
      "cohere.com",
      "together.ai",
      "openrouter.ai",
      "ollama.com",
      "langchain.com",
      "llamaindex.ai",
      "x.ai",
      "grok.com",
      "suno.com",
      "udio.com",
      "ideogram.ai",
      "leonardo.ai",
      "civitai.com",
      "kaggle.com",
      "arxiv.org",
      "paperswithcode.com",
      "lmarena.ai",
      "manus.im",
      "windsurf.com",
      "codeium.com",
      "replit.com",
      "deepseek.com",
      "character.ai",
      "gamma.app",
      "krea.ai",
      "fal.ai",
      "modal.com",
      "weights.gg",
    ],
    keywords: [
      "llm",
      "llms",
      "chatgpt",
      "openai",
      "anthropic",
      "claude",
      "gemini",
      "prompt",
      "prompts",
      "rag",
      "fine-tuning",
      "embeddings",
      "machine learning",
      "deep learning",
      "neural",
      "inteligencia artificial",
      "ai agent",
      "agentes ia",
      "mcp",
      "model context protocol",
      "diffusion",
      "copilot",
      "hugging face",
    ],
  },
  {
    id: "dev_code",
    name: "Desarrollo y Código",
    color: "sage",
    aliases: ["desarrollo", "código", "codigo", "dev", "programación", "programacion", "desarrollo y código"],
    domains: [
      "github.com",
      "gist.github.com",
      "gitlab.com",
      "bitbucket.org",
      "stackoverflow.com",
      "stackexchange.com",
      "npmjs.com",
      "pypi.org",
      "crates.io",
      "pkg.go.dev",
      "codepen.io",
      "codesandbox.io",
      "stackblitz.com",
      "jsfiddle.net",
      "leetcode.com",
      "hackerrank.com",
      "exercism.org",
      "dev.to",
      "hashnode.com",
      "news.ycombinator.com",
      "lobste.rs",
      "roadmap.sh",
      "caniuse.com",
      "regex101.com",
      "jsonlint.com",
      "jwt.io",
      "postman.com",
      "insomnia.rest",
      "swagger.io",
      "react.dev",
      "nextjs.org",
      "vuejs.org",
      "nuxt.com",
      "svelte.dev",
      "astro.build",
      "tailwindcss.com",
      "typescriptlang.org",
      "nodejs.org",
      "deno.com",
      "bun.sh",
      "python.org",
      "rust-lang.org",
      "go.dev",
      "vitejs.dev",
      "prisma.io",
      "drizzle.team",
      "expo.dev",
      "flutter.dev",
      "developer.apple.com",
      "developer.chrome.com",
      "developer.android.com",
      "web.dev",
      "developer.mozilla.org",
      "w3schools.com",
      "css-tricks.com",
      "smashingmagazine.com",
      "playwright.dev",
      "vitest.dev",
      "jestjs.io",
      "electronjs.org",
      "tauri.app",
      "vscode.dev",
      "code.visualstudio.com",
    ],
    keywords: [
      "api",
      "sdk",
      "typescript",
      "javascript",
      "python",
      "golang",
      "rust",
      "react",
      "next.js",
      "nextjs",
      "node.js",
      "backend",
      "frontend",
      "fullstack",
      "graphql",
      "rest api",
      "algoritmo",
      "programación",
      "developer",
      "repository",
      "cli",
      "chrome extension",
      "web audio",
      "css",
      "html",
    ],
  },
  {
    id: "blender_3d",
    name: "3D y Blender",
    color: "ochre",
    aliases: ["blender", "3d", "3d y blender", "modelado 3d", "animación 3d", "animacion 3d", "render"],
    domains: [
      "blender.org",
      "docs.blender.org",
      "extensions.blender.org",
      "studio.blender.org",
      "blenderartists.org",
      "blendermarket.com",
      "superhivemarket.com",
      "blenderkit.com",
      "blendernation.com",
      "blender.stackexchange.com",
      "polyhaven.com",
      "ambientcg.com",
      "hdrihaven.com",
      "poliigon.com",
      "textures.com",
      "3dtextures.me",
      "cgtrader.com",
      "sketchfab.com",
      "turbosquid.com",
      "mixamo.com",
      "quixel.com",
      "fab.com",
      "artstation.com",
      "cgcookie.com",
      "meshy.ai",
      "spline.design",
    ],
    keywords: [
      "blender",
      "geometry nodes",
      "cycles",
      "eevee",
      "sculpting",
      "uv unwrap",
      "rigging",
      "shader",
      "shaders",
      "pbr",
      "3d model",
      "3d modeling",
      "modelado 3d",
      "animación 3d",
      "animacion 3d",
      "render 3d",
      "rendering",
      "grease pencil",
      "substance painter",
      "unreal engine",
      "cinema 4d",
      "zbrush",
      "houdini",
      "three.js",
      "webgl",
      "hdri",
      "texturas 3d",
      "retopology",
    ],
  },
  {
    id: "cloud_aws",
    name: "AWS y Cloud",
    color: "slate",
    aliases: [
      "aws",
      "amazon web services",
      "aws y cloud",
      "nube",
      "cloud",
      "devops",
      "infra",
      "infraestructura",
      "datos",
      "nube, infra y datos",
    ],
    domains: [
      "aws.amazon.com",
      "console.aws.amazon.com",
      "docs.aws.amazon.com",
      "repost.aws",
      "skillbuilder.aws",
      "explore.skillbuilder.aws",
      "aws.training",
      "catalog.workshops.aws",
      "serverlessland.com",
      "cdk.dev",
      "constructs.dev",
      "cloud.google.com",
      "console.cloud.google.com",
      "portal.azure.com",
      "azure.microsoft.com",
      "vercel.com",
      "netlify.com",
      "cloudflare.com",
      "dash.cloudflare.com",
      "railway.app",
      "render.com",
      "fly.io",
      "heroku.com",
      "digitalocean.com",
      "hetzner.com",
      "linode.com",
      "supabase.com",
      "firebase.google.com",
      "console.firebase.google.com",
      "neon.tech",
      "planetscale.com",
      "mongodb.com",
      "upstash.com",
      "turso.tech",
      "docker.com",
      "hub.docker.com",
      "kubernetes.io",
      "terraform.io",
      "registry.terraform.io",
      "grafana.com",
      "datadoghq.com",
      "sentry.io",
      "posthog.com",
      "mixpanel.com",
      "amplitude.com",
      "analytics.google.com",
      "stripe.com",
      "dashboard.stripe.com",
      "auth0.com",
      "clerk.com",
      "resend.com",
      "twilio.com",
      "namecheap.com",
      "porkbun.com",
      "godaddy.com",
      "snowflake.com",
      "databricks.com",
      "dbt.com",
      "getdbt.com",
    ],
    keywords: [
      "aws",
      "amazon web services",
      "ec2",
      "s3",
      "lambda",
      "dynamodb",
      "cloudfront",
      "cloudformation",
      "aws cdk",
      "iam",
      "vpc",
      "ecs",
      "eks",
      "rds",
      "sqs",
      "sns",
      "step functions",
      "api gateway",
      "bedrock",
      "sagemaker",
      "solutions architect",
      "cloud practitioner",
      "serverless",
      "docker",
      "kubernetes",
      "k8s",
      "devops",
      "ci/cd",
      "terraform",
      "gcp",
      "azure",
      "cloudflare",
      "vercel",
      "supabase",
      "firebase",
      "postgres",
      "postgresql",
      "mysql",
      "redis",
      "database",
      "base de datos",
      "hosting",
      "deploy",
      "dns",
      "monitoring",
      "observability",
      "sql",
      "bigquery",
    ],
  },
  {
    id: "languages_english",
    name: "Inglés e Idiomas",
    color: "ochre",
    aliases: ["inglés", "ingles", "english", "idiomas", "inglés e idiomas", "ingles e idiomas"],
    domains: [
      "duolingo.com",
      "wordreference.com",
      "deepl.com",
      "translate.google.com",
      "dictionary.cambridge.org",
      "cambridgeenglish.org",
      "oxfordlearnersdictionaries.com",
      "merriam-webster.com",
      "linguee.com",
      "linguee.es",
      "reverso.net",
      "context.reverso.net",
      "forvo.com",
      "youglish.com",
      "elsaspeak.com",
      "preply.com",
      "italki.com",
      "cambly.com",
      "britishcouncil.org",
      "learnenglish.britishcouncil.org",
      "elllo.org",
      "esl-lab.com",
      "test-english.com",
      "perfect-english-grammar.com",
      "grammarly.com",
      "quillbot.com",
      "languagetool.org",
      "busuu.com",
      "babbel.com",
      "memrise.com",
      "ankiweb.net",
      "quizlet.com",
      "ielts.org",
      "ets.org",
      "engvid.com",
      "rachelsenglish.com",
      "lingq.com",
      "speak.com",
      "tandem.net",
      "hellotalk.com",
    ],
    keywords: [
      "inglés",
      "ingles",
      "english",
      "ielts",
      "toefl",
      "cambridge english",
      "phrasal verbs",
      "phrasal verb",
      "vocabulary",
      "vocabulario",
      "pronunciation",
      "pronunciación",
      "pronunciacion",
      "listening",
      "speaking",
      "grammar",
      "gramática",
      "gramatica",
      "esl",
      "efl",
      "fluency",
      "idiomas",
      "idioms",
      "shadowing",
      "business english",
      "english lesson",
      "learn english",
      "aprender inglés",
      "aprender ingles",
      "english podcast",
      "duolingo",
      "flashcards",
    ],
  },
  {
    id: "design_ux",
    name: "Diseño y UX",
    color: "lavender",
    aliases: ["diseño", "diseno", "ux", "ui", "ui/ux", "diseño y ux"],
    domains: [
      "figma.com",
      "dribbble.com",
      "behance.net",
      "awwwards.com",
      "mobbin.com",
      "refero.design",
      "godly.website",
      "layers.to",
      "framer.com",
      "webflow.com",
      "canva.com",
      "adobe.com",
      "fonts.google.com",
      "fontshare.com",
      "coolors.co",
      "realtimecolors.com",
      "unsplash.com",
      "pexels.com",
      "pixabay.com",
      "lucide.dev",
      "heroicons.com",
      "phosphoricons.com",
      "iconify.design",
      "svgl.app",
      "lottiefiles.com",
      "rive.app",
      "pinterest.com",
      "are.na",
      "cosmos.so",
      "ui.shadcn.com",
      "radix-ui.com",
      "m3.material.io",
      "iconoir.com",
      "tabler.io",
      "colorhunt.co",
      "land-book.com",
      "saaslandingpage.com",
      "lapa.ninja",
      "screenlane.com",
      "penpot.app",
      "sketch.com",
    ],
    keywords: [
      "figma",
      "design system",
      "ui/ux",
      "ui kit",
      "wireframe",
      "prototipo",
      "prototype",
      "typography",
      "tipografía",
      "paleta",
      "color palette",
      "branding",
      "diseño",
      "mockup",
      "iconos",
      "icons",
      "ilustración",
      "illustration",
      "landing page design",
    ],
  },
  {
    id: "product_work",
    name: "Trabajo y Productividad",
    color: "sage",
    aliases: ["trabajo", "productividad", "trabajo y productividad", "oficina", "workspace"],
    domains: [
      "notion.so",
      "notion.site",
      "linear.app",
      "atlassian.net",
      "atlassian.com",
      "trello.com",
      "asana.com",
      "clickup.com",
      "monday.com",
      "airtable.com",
      "coda.io",
      "obsidian.md",
      "miro.com",
      "whimsical.com",
      "excalidraw.com",
      "docs.google.com",
      "sheets.google.com",
      "slides.google.com",
      "drive.google.com",
      "calendar.google.com",
      "mail.google.com",
      "meet.google.com",
      "keep.google.com",
      "zoom.us",
      "slack.com",
      "teams.microsoft.com",
      "outlook.live.com",
      "outlook.office.com",
      "office.com",
      "dropbox.com",
      "loom.com",
      "calendly.com",
      "cal.com",
      "typeform.com",
      "tally.so",
      "raycast.com",
      "zapier.com",
      "make.com",
      "n8n.io",
      "todoist.com",
      "ticktick.com",
      "basecamp.com",
      "craft.do",
      "capacities.io",
      "anytype.io",
      "wetransfer.com",
      "1password.com",
      "bitwarden.com",
    ],
    keywords: [
      "sprint",
      "kanban",
      "roadmap",
      "calendar",
      "reunión",
      "meeting",
      "workspace",
      "workflow",
      "automatización",
      "automation",
      "productividad",
      "productivity",
      "spreadsheet",
      "hoja de cálculo",
      "documento",
      "notas",
    ],
  },
  {
    id: "business_growth",
    name: "Negocios, Producto y Marketing",
    color: "ochre",
    aliases: ["negocios", "producto", "marketing", "startups", "growth", "negocios, producto y marketing"],
    domains: [
      "producthunt.com",
      "indiehackers.com",
      "ycombinator.com",
      "crunchbase.com",
      "techcrunch.com",
      "a16z.com",
      "paulgraham.com",
      "lennysnewsletter.com",
      "stratechery.com",
      "hubspot.com",
      "mailchimp.com",
      "beehiiv.com",
      "convertkit.com",
      "kit.com",
      "semrush.com",
      "ahrefs.com",
      "moz.com",
      "ads.google.com",
      "business.facebook.com",
      "shopify.com",
      "gumroad.com",
      "lemonsqueezy.com",
      "paddle.com",
      "intercom.com",
      "zendesk.com",
      "hotjar.com",
      "similarweb.com",
      "trends.google.com",
      "search.google.com",
      "chromewebstore.google.com",
      "chrome.google.com",
      "apps.apple.com",
      "play.google.com",
      "g2.com",
      "capterra.com",
      "trustpilot.com",
      "apollo.io",
      "brevo.com",
      "klaviyo.com",
      "meta.com",
    ],
    keywords: [
      "startup",
      "saas",
      "marketing",
      "seo",
      "growth",
      "pricing",
      "copywriting",
      "ventas",
      "sales",
      "funnel",
      "b2b",
      "gtm",
      "pitch",
      "mvp",
      "negocio",
      "emprendimiento",
      "monetización",
      "conversion",
      "chrome web store",
      "branding",
      "crm",
    ],
  },
  {
    id: "finance_crypto",
    name: "Finanzas e Inversiones",
    color: "ochre",
    aliases: ["finanzas", "inversiones", "cripto", "crypto", "finanzas e inversiones"],
    domains: [
      "bloomberg.com",
      "reuters.com",
      "wsj.com",
      "ft.com",
      "finance.yahoo.com",
      "tradingview.com",
      "investing.com",
      "coinmarketcap.com",
      "coingecko.com",
      "binance.com",
      "coinbase.com",
      "kraken.com",
      "wise.com",
      "paypal.com",
      "mercadopago.com",
      "mercadopago.com.ar",
      "mercadopago.com.mx",
      "revolut.com",
      "nubank.com.br",
      "interactivebrokers.com",
      "etoro.com",
      "robinhood.com",
      "morningstar.com",
      "seekingalpha.com",
      "finviz.com",
      "dolarhoy.com",
      "ambito.com",
      "cronista.com",
      "balanz.com",
      "invertironline.com",
      "cocos.capital",
      "lemon.me",
      "belo.app",
      "ripio.com",
      "buenbit.com",
      "uala.com.ar",
      "brubank.com",
      "galicia.ar",
      "santander.com.ar",
      "bbva.com.ar",
      "afip.gob.ar",
      "arca.gob.ar",
      "defillama.com",
      "etherscan.io",
    ],
    keywords: [
      "finanzas",
      "inversión",
      "inversiones",
      "bolsa",
      "acciones",
      "etf",
      "cedear",
      "cripto",
      "crypto",
      "bitcoin",
      "ethereum",
      "dólar",
      "dolar",
      "cotización",
      "banco",
      "impuestos",
      "trading",
      "portfolio",
      "presupuesto",
      "finance",
      "stocks",
    ],
  },
  {
    id: "learning_courses",
    name: "Aprendizaje y Cursos",
    color: "ochre",
    aliases: ["aprendizaje", "cursos", "educación", "educacion", "estudio", "aprendizaje y cursos"],
    domains: [
      "coursera.org",
      "udemy.com",
      "edx.org",
      "platzi.com",
      "domestika.org",
      "skillshare.com",
      "khanacademy.org",
      "freecodecamp.org",
      "codecademy.com",
      "frontendmasters.com",
      "egghead.io",
      "laracasts.com",
      "scrimba.com",
      "brilliant.org",
      "ocw.mit.edu",
      "mit.edu",
      "stanford.edu",
      "harvard.edu",
      "deeplearning.ai",
      "fast.ai",
      "teachable.com",
      "hotmart.com",
      "codigofacilito.com",
      "midu.dev",
      "mouredev.pro",
      "faztweb.com",
      "datacamp.com",
      "pluralsight.com",
      "oreilly.com",
      "manning.com",
      "scholar.google.com",
    ],
    keywords: [
      "curso",
      "cursos",
      "course",
      "tutorial",
      "guía",
      "guia",
      "bootcamp",
      "certificación",
      "clase",
      "aprender",
      "learn",
      "workshop",
      "cheatsheet",
      "handbook",
      "ebook",
      "universidad",
      "masterclass",
    ],
  },
  {
    id: "reading_news",
    name: "Lectura y Noticias",
    color: "lavender",
    aliases: ["lectura", "noticias", "blogs", "artículos", "articulos", "lectura y noticias"],
    domains: [
      "medium.com",
      "substack.com",
      "wikipedia.org",
      "es.wikipedia.org",
      "en.wikipedia.org",
      "theverge.com",
      "wired.com",
      "arstechnica.com",
      "nytimes.com",
      "theguardian.com",
      "bbc.com",
      "bbc.co.uk",
      "cnn.com",
      "elpais.com",
      "infobae.com",
      "lanacion.com.ar",
      "clarin.com",
      "pagina12.com.ar",
      "xataka.com",
      "genbeta.com",
      "hipertextual.com",
      "goodreads.com",
      "getpocket.com",
      "readwise.io",
      "instapaper.com",
      "feedly.com",
      "ghost.org",
      "aeon.co",
      "theatlantic.com",
      "economist.com",
      "forbes.com",
      "businessinsider.com",
      "fastcompany.com",
      "hbr.org",
      "wired.es",
      "muyinteresante.com",
      "nationalgeographic.com",
    ],
    keywords: [
      "blog",
      "artículo",
      "article",
      "newsletter",
      "noticias",
      "news",
      "ensayo",
      "essay",
      "revista",
      "magazine",
      "wiki",
      "libro",
      "resumen",
    ],
  },
  {
    id: "video_audio",
    name: "Videos y Audio",
    color: "clay",
    aliases: ["videos", "video", "audio", "streaming", "música", "musica", "entretenimiento", "videos y audio"],
    domains: [
      "youtube.com",
      "youtu.be",
      "vimeo.com",
      "twitch.tv",
      "netflix.com",
      "primevideo.com",
      "disneyplus.com",
      "max.com",
      "hbomax.com",
      "crunchyroll.com",
      "spotify.com",
      "open.spotify.com",
      "music.youtube.com",
      "music.apple.com",
      "podcasts.apple.com",
      "soundcloud.com",
      "bandcamp.com",
      "audible.com",
      "plex.tv",
      "kick.com",
      "dailymotion.com",
      "ted.com",
      "imdb.com",
      "letterboxd.com",
      "rottentomatoes.com",
      "stremio.com",
    ],
    keywords: [
      "video",
      "podcast",
      "playlist",
      "stream",
      "streaming",
      "música",
      "music",
      "película",
      "serie",
      "documental",
      "charla",
      "episode",
    ],
  },
  {
    id: "social_community",
    name: "Redes y Comunidad",
    color: "slate",
    aliases: ["redes", "social", "comunidad", "redes y comunidad"],
    domains: [
      "x.com",
      "twitter.com",
      "linkedin.com",
      "reddit.com",
      "instagram.com",
      "facebook.com",
      "threads.net",
      "bsky.app",
      "mastodon.social",
      "discord.com",
      "discord.gg",
      "t.me",
      "web.telegram.org",
      "web.whatsapp.com",
      "whatsapp.com",
      "tiktok.com",
      "quora.com",
      "skool.com",
      "circle.so",
      "meetup.com",
      "lu.ma",
      "eventbrite.com",
    ],
    keywords: [
      "comunidad",
      "community",
      "foro",
      "forum",
      "meetup",
      "evento",
      "social",
      "thread",
      "hilo",
    ],
  },
  {
    id: "shopping",
    name: "Compras y Tiendas",
    color: "clay",
    aliases: ["compras", "tiendas", "ecommerce", "shopping", "compras y tiendas"],
    domains: [
      "amazon.com",
      "amazon.es",
      "amazon.com.mx",
      "mercadolibre.com",
      "mercadolibre.com.ar",
      "mercadolibre.com.mx",
      "mercadolibre.cl",
      "mercadolibre.com.co",
      "mercadolibre.com.uy",
      "ebay.com",
      "aliexpress.com",
      "temu.com",
      "shein.com",
      "etsy.com",
      "walmart.com",
      "bestbuy.com",
      "target.com",
      "ikea.com",
      "tiendamia.com",
      "fravega.com",
      "megatone.net",
      "cetrogar.com.ar",
      "musimundo.com",
      "falabella.com",
      "zara.com",
      "nike.com",
      "adidas.com",
      "decathlon.com",
      "steampowered.com",
      "store.steampowered.com",
    ],
    keywords: [
      "comprar",
      "precio",
      "oferta",
      "descuento",
      "tienda",
      "shop",
      "store",
      "carrito",
      "envío",
      "producto",
    ],
  },
  {
    id: "travel_maps",
    name: "Viajes y Mapas",
    color: "slate",
    aliases: ["viajes", "mapas", "travel", "viajes y mapas"],
    domains: [
      "maps.google.com",
      "booking.com",
      "airbnb.com",
      "expedia.com",
      "kayak.com",
      "skyscanner.com",
      "despegar.com",
      "despegar.com.ar",
      "almundo.com.ar",
      "turismocity.com.ar",
      "tripadvisor.com",
      "rome2rio.com",
      "uber.com",
      "cabify.com",
      "waze.com",
      "alltrails.com",
      "lonelyplanet.com",
      "aerolineas.com.ar",
      "latamairlines.com",
      "flybondi.com",
      "jetsmart.com",
    ],
    keywords: [
      "vuelo",
      "vuelos",
      "flight",
      "flights",
      "hotel",
      "hoteles",
      "viaje",
      "viajes",
      "travel",
      "mapa",
      "maps",
      "alojamiento",
      "turismo",
      "itinerario",
    ],
  },
  {
    id: "health_lifestyle",
    name: "Salud y Bienestar",
    color: "sage",
    aliases: ["salud", "bienestar", "deporte", "fitness", "salud y bienestar"],
    domains: [
      "strava.com",
      "myfitnesspal.com",
      "headspace.com",
      "calm.com",
      "webmd.com",
      "mayoclinic.org",
      "healthline.com",
      "examine.com",
      "pubmed.ncbi.nlm.nih.gov",
      "nih.gov",
      "garmin.com",
      "connect.garmin.com",
      "whoop.com",
      "ouraring.com",
      "espn.com",
      "ole.com.ar",
      "marca.com",
      "transfermarkt.com",
      "promiedos.com.ar",
    ],
    keywords: [
      "salud",
      "health",
      "entrenamiento",
      "workout",
      "nutrición",
      "receta",
      "recipe",
      "meditación",
      "fitness",
      "running",
      "deporte",
      "gimnasio",
    ],
  },
];

function domainMatchesRule(domain, rule) {
  if (!domain || !rule) return false;
  return domain === rule || domain.endsWith(`.${rule}`);
}

/**
 * Extracts a clean brand/site label from a domain for dynamic domain clustering
 * (e.g. "docs.stripe.com" -> "Stripe", "sub.mysite.com.ar" -> "Mysite").
 */
function labelFromDomain(domain) {
  const parts = domain.split(".").filter(Boolean);
  if (parts.length === 0) return "Otros";
  let core = parts[0];
  if (parts.length >= 3) {
    const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
    const multiTlds = new Set(["com.ar", "com.mx", "com.br", "com.co", "com.es", "com.uy", "co.uk", "org.ar", "edu.ar", "gob.ar"]);
    core = multiTlds.has(lastTwo) ? parts[parts.length - 3] : parts[parts.length - 2];
  } else if (parts.length === 2) {
    core = parts[0];
  }
  const clean = core.replace(/[-_]+/g, " ").trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : domain;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileKeywordMatcher(rawKw) {
  const kw = String(rawKw || "").trim().toLowerCase();
  if (!kw) return null;
  return kw.length <= 3
    ? { kw, regex: new RegExp(`(?:^|[^a-z0-9áéíóúñü])${escapeRegExp(kw)}(?:$|[^a-z0-9áéíóúñü])`, "i") }
    : { kw, regex: null };
}

// Multi-topic container platforms where title/path keywords (e.g. "Blender", "AWS", "English")
// should take precedence over generic platform buckets like "Videos y Audio" or "Aprendizaje".
const MULTI_TOPIC_DOMAINS = new Set([
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "twitch.tv",
  "reddit.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "threads.net",
  "bsky.app",
  "medium.com",
  "substack.com",
  "dev.to",
  "hashnode.com",
  "wikipedia.org",
  "en.wikipedia.org",
  "es.wikipedia.org",
  "udemy.com",
  "coursera.org",
  "edx.org",
  "platzi.com",
  "domestika.org",
  "skillshare.com",
  "gumroad.com",
  "github.com",
  "gist.github.com",
  "gitlab.com",
  "notion.so",
  "notion.site",
  "docs.google.com",
  "drive.google.com",
  "pinterest.com",
  "spotify.com",
  "open.spotify.com",
]);

const CONTAINER_VERTICAL_IDS = new Set([
  "video_audio",
  "social_community",
  "reading_news",
  "learning_courses",
  "product_work",
]);

// Broad macro-vertical rollups to avoid excessive fragmentation in "broad" mode (default)
const BROAD_MACRO_VERTICALS = {
  blender_3d: {
    id: "macro_blender_3d",
    name: "3D y Blender",
    color: "ochre",
    aliases: ["blender", "3d", "3d y blender", "modelado 3d", "animación 3d", "animacion 3d"],
  },
  cloud_aws: {
    id: "macro_cloud_aws",
    name: "AWS y Cloud",
    color: "slate",
    aliases: ["aws", "amazon web services", "cloud", "nube", "devops", "infra", "aws y cloud", "nube, infra y datos"],
  },
  languages_english: {
    id: "macro_languages",
    name: "Inglés e Idiomas",
    color: "ochre",
    aliases: ["inglés", "ingles", "english", "idiomas", "inglés e idiomas", "ingles e idiomas"],
  },
  ai_llm: {
    id: "macro_tech_ai",
    name: "IA y Desarrollo",
    color: "sage",
    aliases: ["ia", "ai", "desarrollo", "código", "codigo", "tech", "ia y desarrollo", "ia y llms", "desarrollo y código"],
  },
  dev_code: {
    id: "macro_tech_ai",
    name: "IA y Desarrollo",
    color: "sage",
    aliases: ["ia", "ai", "desarrollo", "código", "codigo", "tech", "ia y desarrollo", "ia y llms", "desarrollo y código"],
  },
  design_ux: {
    id: "macro_design",
    name: "Diseño y Creatividad",
    color: "lavender",
    aliases: ["diseño", "diseno", "ux", "ui", "diseño y ux", "diseño y creatividad"],
  },
  product_work: {
    id: "macro_work_biz",
    name: "Trabajo y Negocios",
    color: "sage",
    aliases: ["trabajo", "productividad", "negocios", "marketing", "finanzas", "trabajo y negocios", "trabajo y productividad"],
  },
  business_growth: {
    id: "macro_work_biz",
    name: "Trabajo y Negocios",
    color: "sage",
    aliases: ["trabajo", "productividad", "negocios", "marketing", "finanzas", "trabajo y negocios"],
  },
  finance_crypto: {
    id: "macro_work_biz",
    name: "Trabajo y Negocios",
    color: "sage",
    aliases: ["trabajo", "productividad", "negocios", "marketing", "finanzas", "finanzas e inversiones", "trabajo y negocios"],
  },
  learning_courses: {
    id: "macro_learning_reading",
    name: "Aprendizaje y Lectura",
    color: "lavender",
    aliases: ["aprendizaje", "cursos", "lectura", "noticias", "aprendizaje y lectura", "aprendizaje y cursos", "lectura y noticias"],
  },
  reading_news: {
    id: "macro_learning_reading",
    name: "Aprendizaje y Lectura",
    color: "lavender",
    aliases: ["aprendizaje", "cursos", "lectura", "noticias", "aprendizaje y lectura", "lectura y noticias"],
  },
  video_audio: {
    id: "macro_media_social",
    name: "Ocio y Medios",
    color: "clay",
    aliases: ["videos", "audio", "redes", "social", "entretenimiento", "ocio", "ocio y medios", "videos y audio", "redes y comunidad"],
  },
  social_community: {
    id: "macro_media_social",
    name: "Ocio y Medios",
    color: "clay",
    aliases: ["videos", "audio", "redes", "social", "entretenimiento", "ocio", "ocio y medios", "redes y comunidad"],
  },
  shopping: {
    id: "macro_personal",
    name: "Personal y Compras",
    color: "clay",
    aliases: ["compras", "viajes", "salud", "personal", "personal y compras", "compras y tiendas"],
  },
  travel_maps: {
    id: "macro_personal",
    name: "Personal y Compras",
    color: "clay",
    aliases: ["compras", "viajes", "salud", "personal", "personal y compras", "viajes y mapas"],
  },
  health_lifestyle: {
    id: "macro_personal",
    name: "Personal y Compras",
    color: "clay",
    aliases: ["compras", "viajes", "salud", "personal", "personal y compras", "salud y bienestar"],
  },
};

// Pre-compile keyword matchers once at module load for fast classification on large tab lists
const COMPILED_TAXONOMY = VERTICAL_TAXONOMY.map((vertical) => ({
  vertical,
  domainSet: new Set(vertical.domains),
  matchers: vertical.keywords.map(compileKeywordMatcher).filter(Boolean),
}));

function domainMatchesCompiled(domain, domainSet) {
  if (!domain) return false;
  if (domainSet.has(domain)) return true;
  // Walk parent domain suffixes (e.g. sub.docs.github.com -> docs.github.com -> github.com)
  let dot = domain.indexOf(".");
  while (dot !== -1) {
    const suffix = domain.slice(dot + 1);
    if (domainSet.has(suffix)) return true;
    dot = domain.indexOf(".", dot + 1);
  }
  return false;
}

function isMultiTopicDomain(domain) {
  return domainMatchesCompiled(domain, MULTI_TOPIC_DOMAINS);
}

function matcherMatchesText(text, matcher) {
  if (!text) return false;
  return matcher.regex ? matcher.regex.test(text) : text.includes(matcher.kw);
}

/**
 * Parses comma- or newline-separated terms (keywords or domains) for a custom vertical.
 */
export function parseCustomVerticalTerms(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((t) => String(t || "").trim()).filter(Boolean))];
  }
  return [
    ...new Set(
      String(raw || "")
        .split(/[,\n;]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    ),
  ];
}

function looksLikeDomainTerm(term) {
  const clean = String(term || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  return Boolean(clean && !/\s/.test(clean) && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(clean));
}

function compileCustomVerticals(customVerticals = []) {
  const compiled = [];
  for (const cv of customVerticals || []) {
    const name = String(cv?.name || "").trim();
    if (!name) continue;
    const rawTerms = parseCustomVerticalTerms(cv.terms);
    const domainSet = new Set();
    const keywordSet = new Set();

    for (const term of rawTerms) {
      if (looksLikeDomainTerm(term)) {
        const d = extractDomain(term);
        if (d) domainSet.add(d);
      } else {
        keywordSet.add(term.toLowerCase());
      }
    }

    // Always include the vertical's own name as a keyword when no terms or as an extra match
    if (name.length >= 2) {
      keywordSet.add(name.toLowerCase());
    }

    const matchers = [...keywordSet].map(compileKeywordMatcher).filter(Boolean);
    compiled.push({
      vertical: {
        id: cv.id || `custom_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        name,
        color: cv.color || "slate",
        aliases: [name.toLowerCase()],
        isCustom: true,
      },
      domainSet,
      matchers,
    });
  }
  return compiled;
}

function scoreEntriesByText(entries, titleLower, pathAndQuery, { skipIds = null } = {}) {
  let bestVertical = null;
  let bestScore = 0;

  for (const entry of entries) {
    if (skipIds && skipIds.has(entry.vertical.id)) continue;
    let score = 0;
    let kwHits = 0;
    for (const m of entry.matchers) {
      if (matcherMatchesText(titleLower, m)) {
        score += 18;
        kwHits += 1;
      } else if (matcherMatchesText(pathAndQuery, m)) {
        score += 14;
        kwHits += 1;
      }
      if (kwHits >= 4) break;
    }

    if (score > bestScore) {
      bestScore = score;
      bestVertical = entry.vertical;
    }
  }

  return bestVertical && bestScore >= 14 ? { vertical: bestVertical, score: bestScore } : null;
}

function resolveVerticalForGranularity(vertical, granularity = "broad") {
  if (!vertical || vertical.isCustom || granularity === "detailed") {
    return vertical;
  }
  return BROAD_MACRO_VERTICALS[vertical.id] || vertical;
}

/**
 * Classifies a single tab against user custom verticals, existing group rules, and vertical taxonomy.
 * Returns either:
 *  - { kind: "existing", group }
 *  - { kind: "vertical", vertical, domain, score }
 *  - { kind: "unclassified", domain }
 */
export function classifyTab(
  tab,
  existingGroups = [],
  { respectExistingDomains = true, customVerticals = [], compiledCustom = null, granularity = "broad" } = {}
) {
  const domain = extractDomain(tab.url);
  const customEntries = compiledCustom || compileCustomVerticals(customVerticals);

  let pathAndQuery = "";
  try {
    const u = new URL(normalizeUrl(tab.url));
    pathAndQuery = `${u.hostname} ${u.pathname} ${u.search}`.toLowerCase();
  } catch {
    pathAndQuery = String(tab.url || "").toLowerCase();
  }
  const titleLower = String(tab.title || "").toLowerCase();

  // 0. Highest priority: user-defined custom verticals (match by domain OR title/URL keywords)
  if (customEntries.length > 0) {
    if (domain) {
      for (const entry of customEntries) {
        if (domainMatchesCompiled(domain, entry.domainSet)) {
          return { kind: "vertical", vertical: entry.vertical, domain, score: 120 };
        }
      }
    }
    const customTextHit = scoreEntriesByText(customEntries, titleLower, pathAndQuery);
    if (customTextHit) {
      return { kind: "vertical", vertical: customTextHit.vertical, domain, score: 110 + customTextHit.score };
    }
  }

  const multiTopic = isMultiTopicDomain(domain);

  // 1. Respect explicit user-defined domain rules on non-inbox groups (for dedicated domains)
  if (respectExistingDomains && domain && !multiTopic) {
    for (const g of existingGroups) {
      if (g.id === "grp_inbox") continue;
      if ((g.domains || []).some((rule) => domainMatchesRule(domain, rule))) {
        return { kind: "existing", group: g, domain };
      }
    }
  }

  // 2. For multi-topic platforms (YouTube, Udemy, Reddit, Medium, GitHub, etc.),
  //    try topical keyword classification BEFORE falling back to generic platform buckets.
  if (multiTopic) {
    const topicHit = scoreEntriesByText(COMPILED_TAXONOMY, titleLower, pathAndQuery, {
      skipIds: CONTAINER_VERTICAL_IDS,
    });
    if (topicHit) {
      return {
        kind: "vertical",
        vertical: resolveVerticalForGranularity(topicHit.vertical, granularity),
        domain,
        score: topicHit.score,
      };
    }

    // If no topic keyword matched, check existing group domain rules before generic taxonomy
    if (respectExistingDomains && domain) {
      for (const g of existingGroups) {
        if (g.id === "grp_inbox") continue;
        if ((g.domains || []).some((rule) => domainMatchesRule(domain, rule))) {
          return { kind: "existing", group: g, domain };
        }
      }
    }
  }

  // 3. Direct domain match in vertical taxonomy
  if (domain) {
    for (const entry of COMPILED_TAXONOMY) {
      if (domainMatchesCompiled(domain, entry.domainSet)) {
        return {
          kind: "vertical",
          vertical: resolveVerticalForGranularity(entry.vertical, granularity),
          domain,
          score: 100,
        };
      }
    }
  }

  // 4. Fallback pass: score URL path / hostname & title keywords across all verticals
  const textHit = scoreEntriesByText(COMPILED_TAXONOMY, titleLower, pathAndQuery);
  if (textHit) {
    return {
      kind: "vertical",
      vertical: resolveVerticalForGranularity(textHit.vertical, granularity),
      domain,
      score: textHit.score,
    };
  }

  return { kind: "unclassified", domain };
}

/**
 * Finds an existing group that semantically matches a vertical (by name or alias)
 * so we reuse user groups like "Trabajo", "Aprendizaje", "Blender", "AWS", or "Inglés".
 */
function findMatchingExistingGroupForVertical(existingGroups, vertical) {
  const targetNames = new Set([vertical.name.toLowerCase(), ...(vertical.aliases || []).map((a) => a.toLowerCase())]);
  for (const g of existingGroups) {
    if (g.id === "grp_inbox") continue;
    const norm = String(g.name || "").trim().toLowerCase();
    if (targetNames.has(norm)) return g;
  }
  return null;
}

/**
 * Builds a complete, non-destructive organization plan that the UI can preview before applying.
 *
 * @param {Array} groups - Current state.groups
 * @param {Object} options
 * @param {"inbox"|"all"} options.scope - Organize only grp_inbox tabs or all saved tabs
 * @param {boolean} options.dedupe - Remove canonical duplicates before organizing
 * @param {"broad"|"detailed"} options.granularity - Broad macro-verticals (default) vs detailed split
 * @param {Array} options.customVerticals - User-defined custom verticals ({ id, name, color, terms })
 */
export function buildOrganizationPlan(
  groups = [],
  { scope = "inbox", dedupe = true, granularity = "broad", customVerticals = [] } = {}
) {
  const workingGroups = dedupe ? deduplicateGroups(groups).groups : groups;
  const dupInfo = findDuplicateTabs(groups);
  const removedDuplicates = dedupe ? dupInfo.totalDuplicates : 0;
  const compiledCustom = compileCustomVerticals(customVerticals);

  const sourceTabs = [];
  for (const g of workingGroups) {
    if (scope === "inbox" && g.id !== "grp_inbox") continue;
    for (const tab of g.tabs || []) {
      sourceTabs.push({ tab, fromGroupId: g.id });
    }
  }

  // Buckets keyed by planKey
  const buckets = new Map();
  const unclassified = [];
  const palette = ["slate", "sage", "ochre", "lavender", "clay"];
  let paletteIdx = 0;

  const getOrCreateBucket = (planKey, meta) => {
    if (!buckets.has(planKey)) {
      buckets.set(planKey, {
        planKey,
        name: meta.name,
        color: meta.color,
        existingGroupId: meta.existingGroupId || null,
        isNew: !meta.existingGroupId,
        isCustom: Boolean(meta.isCustom),
        verticalId: meta.verticalId || null,
        tabs: [],
        domains: new Set(),
      });
    }
    return buckets.get(planKey);
  };

  for (const entry of sourceTabs) {
    const res = classifyTab(entry.tab, workingGroups, {
      respectExistingDomains: scope === "inbox",
      compiledCustom,
      granularity,
    });

    if (res.kind === "existing") {
      const bucket = getOrCreateBucket(`grp:${res.group.id}`, {
        name: res.group.name,
        color: res.group.color || "slate",
        existingGroupId: res.group.id,
      });
      bucket.tabs.push(entry);
      if (res.domain) bucket.domains.add(res.domain);
    } else if (res.kind === "vertical") {
      const existing = findMatchingExistingGroupForVertical(workingGroups, res.vertical);
      const key = existing ? `grp:${existing.id}` : `vert:${res.vertical.id}`;
      const bucket = getOrCreateBucket(key, {
        name: existing ? existing.name : res.vertical.name,
        color: existing ? existing.color || res.vertical.color : res.vertical.color,
        existingGroupId: existing ? existing.id : null,
        isCustom: Boolean(res.vertical.isCustom),
        verticalId: res.vertical.id,
      });
      bucket.tabs.push(entry);
      if (res.domain) bucket.domains.add(res.domain);
    } else {
      unclassified.push({ ...entry, domain: res.domain });
    }
  }

  // Secondary clustering: ONLY in "detailed" mode, and only for domains with 3+ tabs
  const remainingInbox = [];
  if (granularity === "detailed") {
    const byDomain = new Map();
    for (const item of unclassified) {
      const d = item.domain || "";
      if (!d) continue;
      if (!byDomain.has(d)) byDomain.set(d, []);
      byDomain.get(d).push(item);
    }

    for (const item of unclassified) {
      const d = item.domain || "";
      const peers = d ? byDomain.get(d) : null;
      if (peers && peers.length >= 3) {
        const name = labelFromDomain(d);
        const existing = workingGroups.find(
          (g) => g.id !== "grp_inbox" && g.name.toLowerCase() === name.toLowerCase()
        );
        const key = existing ? `grp:${existing.id}` : `dom:${d}`;
        const bucket = getOrCreateBucket(key, {
          name: existing ? existing.name : name,
          color: existing ? existing.color || "slate" : palette[paletteIdx++ % palette.length],
          existingGroupId: existing ? existing.id : null,
        });
        bucket.tabs.push(item);
        bucket.domains.add(d);
      } else {
        remainingInbox.push(item);
      }
    }
  } else {
    remainingInbox.push(...unclassified);
  }

  // Sort proposals: custom verticals first (by count), then standard verticals by tab count descending
  const proposals = [...buckets.values()]
    .map((b) => ({
      ...b,
      domains: [...b.domains],
      movedCount: b.tabs.filter((e) => e.fromGroupId !== b.existingGroupId).length,
    }))
    .filter((b) => b.tabs.length > 0 && (b.isNew || b.movedCount > 0))
    .sort((a, b) => Number(b.isCustom) - Number(a.isCustom) || b.tabs.length - a.tabs.length);

  return {
    scope,
    dedupe,
    granularity,
    totalScanned: sourceTabs.length,
    removedDuplicates,
    proposals,
    remainingCount: remainingInbox.length,
  };
}

/**
 * Applies the selected proposals from a previously built organization plan onto a cloned groups list.
 * Returns { groups, movedTabs, createdGroups, removedDuplicates }.
 */
export function applyOrganizationPlan(groups = [], plan, selectedPlanKeys = null) {
  let working = plan.dedupe ? deduplicateGroups(groups).groups : groups.map((g) => ({ ...g, tabs: [...(g.tabs || [])] }));
  const selectedSet = selectedPlanKeys ? new Set(selectedPlanKeys) : new Set(plan.proposals.map((p) => p.planKey));

  const chosenProposals = plan.proposals.filter((p) => selectedSet.has(p.planKey));
  if (chosenProposals.length === 0) {
    return {
      groups: working,
      movedTabs: 0,
      createdGroups: 0,
      removedDuplicates: plan.removedDuplicates,
    };
  }

  // Collect IDs (and canonical keys for legacy tabs without IDs) of tabs being moved
  const movingTabIds = new Set();
  const movingLegacyKeys = new Set();
  for (const p of chosenProposals) {
    for (const entry of p.tabs) {
      if (entry.fromGroupId !== p.existingGroupId) {
        if (entry.tab.id) {
          movingTabIds.add(entry.tab.id);
        } else {
          const k = canonicalizeUrl(entry.tab.url);
          if (k) movingLegacyKeys.add(k);
        }
      }
    }
  }

  // Strip moving tabs from current groups
  working = working.map((g) => ({
    ...g,
    domains: [...(g.domains || [])],
    tabs: (g.tabs || []).filter((t) =>
      t.id ? !movingTabIds.has(t.id) : !movingLegacyKeys.has(canonicalizeUrl(t.url))
    ),
  }));

  let createdGroups = 0;
  let movedTabs = 0;

  for (const p of chosenProposals) {
    let target = p.existingGroupId ? working.find((g) => g.id === p.existingGroupId) : null;
    if (!target) {
      target = {
        id: uid("grp"),
        name: p.name.slice(0, 40),
        color: p.color || "slate",
        domains: [],
        tabs: [],
        createdAt: Date.now(),
      };
      working.push(target);
      createdGroups += 1;
    }

    // Add newly observed dedicated domains as auto-routing rules (skip multi-topic platforms like YouTube/GitHub)
    const domainSet = new Set(target.domains || []);
    for (const d of p.domains || []) {
      if (d && !isMultiTopicDomain(d) && domainSet.size < 12) domainSet.add(d);
    }
    target.domains = [...domainSet];

    const existingKeys = new Set((target.tabs || []).map((t) => canonicalizeUrl(t.url)));
    for (const entry of p.tabs) {
      if (entry.fromGroupId === target.id) continue;
      const key = canonicalizeUrl(entry.tab.url);
      if (existingKeys.has(key)) continue;
      target.tabs.push(entry.tab);
      existingKeys.add(key);
      movedTabs += 1;
    }
  }

  return {
    groups: working,
    movedTabs,
    createdGroups,
    removedDuplicates: plan.removedDuplicates,
  };
}
