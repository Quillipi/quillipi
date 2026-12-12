/**
 * The Teams plan (since 0.9.0; Design: Teams, TD16): what it will cost, that it is free during early
 * access, that teams joining now keep the price for life and that nothing is charged without
 * asking, what it covers, and "Can't afford it? Email me." Make an organization shows it before Start
 * free; an organization's Settings show it with how much of it is in use.
 */
import { type OrgPlan, TEAMS_GUESTS, TEAMS_MEMBERS, TEAMS_PRICE } from '@inklog/core';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';

export function PlanCard({ plan, tile, name, children }: { plan?: OrgPlan; tile: ReactNode; name: string; children?: ReactNode }) {
  const price = plan?.price ?? TEAMS_PRICE;
  const early = !plan || plan.state === 'early-access';
  return (
    <section aria-label="The Teams plan" className="relative overflow-hidden rounded-[20px] bg-linear-to-b from-[#2b2244] to-[#1b1628] px-6 pt-6 pb-5 text-white">
      <span className="pointer-events-none absolute inset-x-10 -top-6 h-20 rounded-full bg-[#8a6cff]/35 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-center gap-3">
        {tile}
        <div className="min-w-0">
          <p className="truncate text-[13px] text-white/60">{name}</p>
          <h3 className="text-[17px] font-semibold tracking-[-0.015em]">Teams</h3>
        </div>
        {early && <span className="ml-auto rounded-full bg-[#8a6cff]/25 px-2.5 py-1 text-[11.5px] font-semibold tracking-wide text-[#d6ccff] uppercase">Early access</span>}
      </div>
      <p className="relative mt-5 flex items-baseline gap-2">
        <span className="text-[34px] leading-none font-semibold tracking-[-0.03em]">${price}</span>
        <span className="text-[14px] text-white/65">a month per team</span>
      </p>
      <p className="relative mt-3 text-[14px] leading-relaxed text-white/80">
        {early ? (
          <>
            <strong className="font-semibold text-white">Free during early access.</strong> Teams that join now keep ${price} for life. Nothing is charged without asking.
          </>
        ) : (
          <>The price this team keeps for life. Nothing is charged without asking.</>
        )}
      </p>
      <ul className="relative mt-4 flex flex-col gap-2 text-[13.5px] text-white/85">
        <li className="flex items-center gap-2">
          <Check className="size-4 text-[#b9a8ff]" strokeWidth={2.6} aria-hidden="true" /> Up to {plan?.members ?? TEAMS_MEMBERS} members
        </li>
        <li className="flex items-center gap-2">
          <Check className="size-4 text-[#b9a8ff]" strokeWidth={2.6} aria-hidden="true" /> Guests free, up to {plan?.guests ?? TEAMS_GUESTS}
        </li>
      </ul>
      {children}
      <p className="relative mt-5 border-t border-white/10 pt-4 text-[13px] text-white/60">
        Can’t afford it?{' '}
        <a className="font-medium text-white underline-offset-2 hover:underline" href="mailto:hello@quillipi.app?subject=Quillipi%20Teams">
          Email me.
        </a>
      </p>
    </section>
  );
}
