/* ZelyMusic : une notification par nouveau compte, puis une par nouvelle plateforme, dans le même salon Discord que FortDex.
 * POST /zelymusic {platform}, avec le jeton Firebase du compte. La fiche /zelymusicUsers/{uid} est relue avec ce jeton. */
const PLATEFORMES = { windows: 'Windows (PC)', android: 'Android', web: 'Site web' };

export async function zelymusic(req, env, { verifier, plain, json, stub }) {
  const m = /^Bearer\s+(.+)$/.exec(req.headers.get('Authorization') || '');
  if (!m) return json({ error: 'auth' }, 401);
  let claims, body = {};
  try { claims = await verifier(m[1], env.FIREBASE_PROJECT_ID); } catch (e) { return json({ error: 'token' }, 401); }
  try { body = await req.json(); } catch (e) { /* refusé juste après */ }
  const platform = Object.hasOwn(PLATEFORMES, body.platform) ? body.platform : null;
  if (!platform) return json({ error: 'platform' }, 400);
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/zelymusicUsers/${claims.sub}`, { headers: { Authorization: 'Bearer ' + m[1] } });
  if (!r.ok) return json({ error: 'fiche', status: r.status }, 409);
  const fiche = plain((await r.json()).fields || {});
  if (!fiche[platform]) return json({ error: 'plateforme jamais utilisée' }, 409);
  return stub.fetch('https://do/zelymusic', { method: 'POST', body: JSON.stringify({ uid: claims.sub, platform, name: fiche.name, photo: fiche.photo, version: fiche.version }) });
}

/** Dans le Durable Object : clés « zm: », séparées de celles de FortDex. */
export async function noterZelymusic(S, env, b, { clip, json }) {
  const compte = 'zm:u:' + b.uid, plateforme = `zm:p:${b.uid}:${b.platform}`;
  const deja = await S.get(['zm:n', 'zm:n:web', 'zm:n:android', 'zm:n:windows', compte, plateforme]);
  if (deja.get(plateforme)) return json({ new: false });
  const connu = deja.get(compte), n = connu || (deja.get('zm:n') || 0) + 1;
  const par = Object.fromEntries(Object.keys(PLATEFORMES).map(p => [p, (deja.get('zm:n:' + p) || 0) + (p === b.platform ? 1 : 0)]));
  const totaux = `Web : **${par.web}** · Android : **${par.android}** · PC : **${par.windows}**`, nom = clip(b.name, 60);
  const embed = {
    ...(connu
      ? { title: '📲 ZelyMusic sur un nouvel appareil', description: `**${nom}** (inscrit n° ${n}) utilise maintenant ZelyMusic sur **${PLATEFORMES[b.platform]}**.`, color: 0x7a5cf0, fields: [{ name: 'Utilisateurs par plateforme', value: totaux }] }
      : { title: '🎵 Nouvelle inscription sur ZelyMusic !', description: `**${nom}** est la **${n}${n === 1 ? 're' : 'e'} personne** inscrite.`, color: 0x9b7bff, fields: [{ name: 'Plateforme', value: PLATEFORMES[b.platform], inline: true }, ...(b.platform === 'web' ? [] : [{ name: 'Version', value: clip(b.version, 20), inline: true }]), { name: 'Inscrits', value: `Total : **${n}**\n${totaux}` }] }),
    timestamp: new Date().toISOString(), footer: { text: 'ZelyMusic · inscriptions vérifiées (compte Google)' },
  };
  if (/^https:\/\/lh3\.googleusercontent\.com\//.test(b.photo || '')) embed.thumbnail = { url: b.photo };
  if (!env.DISCORD_WEBHOOK) return json({ error: 'webhook' }, 503);
  // Rien n'est retenu si Discord n'a pas répondu : l'application réessaiera à sa prochaine ouverture
  const r = await fetch(env.DISCORD_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'ZelyMusic', avatar_url: 'https://zelyvaro.github.io/ZelyMusic/icone-512.png', embeds: [embed], allowed_mentions: { parse: [] } }) }).catch(() => null);
  if (!r?.ok) return json({ error: 'discord', status: r?.status }, 502);
  await S.put({ [compte]: n, [plateforme]: 1, 'zm:n': Math.max(deja.get('zm:n') || 0, n), ['zm:n:' + b.platform]: par[b.platform] });
  return json({ new: true, n });
}
