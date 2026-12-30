import { subjectArt } from '@/lib/subject-art';
import type { SubjectLook } from '@/lib/subject-look';

/** Colours a grey picture with the subject colour, keeping its light and shadow. Use as `filter: url(#id)`. */
export function SubjectTint({ id, look }: { id: string; look: SubjectLook }) {
  const [red, green, blue] = look.tables;
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" className="sh-defs">
      <filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncR type="table" tableValues={red} />
          <feFuncG type="table" tableValues={green} />
          <feFuncB type="table" tableValues={blue} />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}

export function SubjectPicture({ name, saved, tint, size, className }: { name: string; saved: string | null; tint: string; size: 'large' | 'small'; className?: string }) {
  const art = subjectArt(name, saved);
  return art ? <img src={art[size]} alt="" draggable={false} decoding="async" className={className} style={{ filter: `url(#${tint})` }} /> : null;
}
