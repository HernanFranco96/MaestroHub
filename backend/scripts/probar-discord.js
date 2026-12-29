// Manda un mensaje de prueba al canal de Discord. Uso: docker compose exec backend node scripts/probar-discord.js
import { crearDiscord } from "../src/avisos/discord.js";

try {
  const discord = crearDiscord();
  if (!discord) throw new Error("falta DISCORD_WEBHOOK_URL");
  await discord.enviar({ titulo: "Vigía: mensaje de prueba", texto: "Si ves esto, los avisos de AP en 0 clientes están bien configurados." });
  console.log("Mensaje publicado");
} catch (err) {
  console.error(`No se pudo enviar: ${err.message}`);
  process.exit(1);
}
