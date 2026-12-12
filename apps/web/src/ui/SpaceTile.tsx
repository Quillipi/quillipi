/**
 * A space's tile (since 0.9.0): an organization's colour with its initials, or your GitHub picture
 * for your own notebooks, falling back to your initials on Quillipi's violet. Rounded squares, as the
 * rail's places, so a space never looks like a person's round face.
 */
import { type Org, orgInitials } from '@inklog/core';
import { useState } from 'react';
import { cn } from '../lib/cn';
import { avatarUrl, initialsOf } from '../spaces';
import { useShelf } from '../store';

export function OrgTile({ org, size = 32, className }: { org: Pick<Org, 'name' | 'colour'>; size?: number; className?: string }) {
  return (
    <span
      className={cn('grid shrink-0 place-items-center font-semibold tracking-[-0.02em] text-white shadow-[inset_0_1px_0_rgb(255_255_255/28%),0_1px_2px_rgb(27_24_38/18%)] select-none', className)}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        fontSize: Math.round(size * 0.4),
        background: `linear-gradient(145deg, color-mix(in srgb, ${org.colour} 78%, white), ${org.colour})`,
      }}
      aria-hidden="true"
    >
      {orgInitials(org.name)}
    </span>
  );
}

/** Your own notebooks' tile: your GitHub picture, or your initials. */
export function PersonTile({ size = 32, className }: { size?: number; className?: string }) {
  const me = useShelf((state) => state.me);
  const [broken, setBroken] = useState(false);
  const picture = avatarUrl(me, size * 2);
  return (
    <span
      className={cn('grid shrink-0 place-items-center overflow-hidden bg-linear-to-br from-[#b9a8f5] to-[#7c5cf5] font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/28%),0_1px_2px_rgb(27_24_38/18%)] select-none', className)}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {picture && !broken ? <img className="size-full object-cover" src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : initialsOf(me)}
    </span>
  );
}
