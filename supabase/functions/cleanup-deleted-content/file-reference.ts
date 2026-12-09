export function ownedFileReference(value: string, owner: string, serviceUrl: string): { bucket: string; path: string } | null {
  let bucket = 'exam-files';
  let path = value;
  try {
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (url.origin !== new URL(serviceUrl).origin) return null;
      const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
      if (!match) return null;
      bucket = decodeURIComponent(match[1]); path = decodeURIComponent(match[2]);
    }
  } catch { return null; }
  if (!['exam-files', 'exam-figures'].includes(bucket) || !path.startsWith(`${owner}/`) || path.split('/').some(part => !part || part === '..' || part === '.') || path.includes('\\')) return null;
  return { bucket, path };
}
