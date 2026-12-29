/** Identidad de una vacante chilena, independiente de los parámetros de seguimiento. */
export function portalLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  let link: URL;
  try { link = new URL(value); } catch { return null; }
  if (link.protocol !== 'https:' || link.username || link.password || link.port) return null;
  // Indeed Job Search entrega enlaces cortos opacos. Conservar el enlace íntegro.
  if (link.hostname === 'to.indeed.com' && /^\/[a-z0-9]{12}$/i.test(link.pathname) && !link.search && !link.hash) {
    return { platform: 'Indeed', id: 'short:' + link.pathname.slice(1), url: link.href };
  }
  if (['cl.indeed.com','www.indeed.com','indeed.com'].includes(link.hostname)) {
    const key = link.searchParams.get('jk') || link.searchParams.get('vjk') || link.searchParams.get('currentJobId');
    if (!key || !/^[a-f0-9]{16}$/i.test(key)) return null;
    const id = key.toLowerCase();
    return { platform: 'Indeed', id, url: 'https://cl.indeed.com/viewjob?jk=' + id };
  }
  if (link.hostname === 'cl.computrabajo.com') {
    const path = link.pathname.replace(/\/+$/, '');
    if (!/^\/ofertas-de-trabajo\/oferta-de-trabajo-[^/]+$/i.test(path)) return null;
    const id = path.match(/[-_]([a-f0-9]{32}|\d{6,})(?:\.html?)?$/i)?.[1];
    if (id) return { platform: 'Computrabajo', id: id.toUpperCase(), url: link.origin + path };
  }
  return null;
}
