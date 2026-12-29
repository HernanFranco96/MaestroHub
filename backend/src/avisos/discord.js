// Envío a un canal de Discord por webhook. Sin DISCORD_WEBHOOK_URL devuelve null: los avisos quedan apagados.
// La dirección del webhook es secreta (quien la tiene puede escribir en el canal): nunca va en un error ni en el log.
const LIMITE_MS = 10000;
const HOSTS = ["discord.com", "discordapp.com"];

export function crearDiscord(env = process.env, pedir = fetch) {
  const texto = (env.DISCORD_WEBHOOK_URL ?? "").trim();
  if (!texto) return null;
  const url = URL.canParse(texto) ? new URL(texto) : null;
  if (url?.protocol !== "https:" || !HOSTS.includes(url.hostname) || !url.pathname.startsWith("/api/webhooks/")) {
    throw new Error("DISCORD_WEBHOOK_URL no es una dirección de webhook de Discord");
  }
  url.searchParams.set("wait", "true"); // responde recién cuando el mensaje quedó publicado
  return {
    async enviar({ titulo, texto: description }) {
      const r = await pedir(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Sin menciones: un nombre de AP con @ no puede avisarle a nadie.
        body: JSON.stringify({ username: "Vigía", allowed_mentions: { parse: [] }, embeds: [{ title: titulo, description, color: 0xdc2626 }] }),
        signal: AbortSignal.timeout(LIMITE_MS),
      });
      if (!r.ok) throw new Error(`Discord respondió ${r.status}`);
      await r.body?.cancel();
    },
  };
}
