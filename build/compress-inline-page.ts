import type { Plugin } from "vite";
import { deflateRawSync } from "node:zlib";

/**
 * Packs a finished single-file page into one deflate-raw stream: the stylesheet,
 * the body markup and the module script, base64-encoded, with a ten-line
 * bootstrap that unpacks it using the browser's own
 * `DecompressionStream("deflate-raw")` — no pako, no `eval` (the code is handed
 * to a Blob URL, so it still runs as a real module).
 *
 * Why bother: the sender ships as one HTML file, so its byte count is the
 * product. Minified JS still compresses ~2:1; base64 gives 33% back, but the net
 * is roughly 45% off the whole page. Putting the CSS and markup in the same
 * stream beats leaving them as plain text — both are highly compressible, and
 * their 2.5 KB of literal markup costs more than their ~700 B share of the blob.
 *
 * Used only by the minimal-sender build; the full sender stays readable.
 */
export function compressInlinePage(): Plugin {
  return {
    name: "compress-inline-page",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "asset" || !output.fileName.endsWith(".html")) continue;
        const html = String(output.source);
        const script = html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/);
        const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/);
        const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/);
        const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/);
        if (!script || !body || !head) continue;

        // The stylesheet rides inside the body markup: a `<style>` in the body applies
        // just as well, and it saves the bootstrap a whole head-append statement.
        const payload = JSON.stringify({
          h: (style ? `<style>${style[1]}</style>` : "") + body[1]!.trim(),
          j: script[1]!,
        });
        const packed = deflateRawSync(Buffer.from(payload, "utf8"), { level: 9 }).toString("base64");
        // Head keeps only what must exist before the unpacker runs: the charset and the
        // window title. Matched separately — one combined regex silently drops the
        // `</title>` closing tag and the whole page then renders as a title string.
        const charsetTag = html.match(/<meta charset[^>]*>/)?.[0] ?? "";
        const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/);
        const headTags = charsetTag + (titleTag ? `<title>${titleTag[1]}</title>` : "");
        const bootstrap =
          `<script id="d" type="text/plain">${packed}</script>` +
          `<script>const b=Uint8Array.from(atob(d.textContent),c=>c.charCodeAt(0));` +
          `new Response(new Response(b).body.pipeThrough(new DecompressionStream("deflate-raw")))` +
          `.text().then(t=>{const{h,j}=JSON.parse(t);` +
          `document.body.innerHTML=h;` +
          `import(URL.createObjectURL(new Blob([j],{type:"text/javascript"})))})</script>`;

        // Keep any leading doctype/banner comment the license plugin inserted.
        const prefix = html.slice(0, html.indexOf("<html")) + "<html><head>" + headTags + "</head><body>";
        const next = `${prefix}${bootstrap}</body></html>`;
        console.log(
          `compress-inline-page: ${html.length} B -> ${next.length} B ` +
            `(payload ${payload.length} B, packed ${packed.length} B)`,
        );
        output.source = next;
      }
    },
  };
}