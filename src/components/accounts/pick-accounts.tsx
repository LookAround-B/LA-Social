"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import type { Platform } from "@prisma/client";
import { cancelConnect, confirmConnect } from "@/actions/connect";
import { PLATFORMS } from "@/lib/platforms";
import { toast } from "@/lib/toast";
import { Pill, PlatformIcon, cn } from "@/components/ui";

export type Choice = { key: string; platform: Platform; name: string; handle: string | null; avatarUrl: string | null; state: "new" | "reconnect" | "other" };

export function PickAccounts({ pendingId, choices, brandName }: { pendingId: string; choices: Choice[]; brandName: string }) {
  const router = useRouter();
  // Accounts already on this brand stay ticked so reconnecting is one click; new ones are a deliberate choice.
  const [picked, setPicked] = useState<string[]>(choices.filter((c) => c.state === "reconnect" || (choices.length === 1 && c.state === "new")).map((c) => c.key));
  const [pending, start] = useTransition();
  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));

  return (
    <>
      <div className="card overflow-hidden">
        {choices.map((c) => {
          const blocked = c.state === "other";
          return (
            <label key={c.key} className={cn("list-row flex items-center gap-3.5 px-6 py-3.5", blocked ? "opacity-55" : "cursor-pointer")}>
              <input type="checkbox" className="h-4 w-4 accent-[#2563EB]" checked={picked.includes(c.key)} disabled={blocked || pending} onChange={() => toggle(c.key)} />
              <PlatformIcon platform={c.platform} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold">{c.name}</span>
                <span className="block truncate text-[12px] text-muted">{c.handle ?? PLATFORMS[c.platform].accountType}</span>
              </span>
              {c.state === "reconnect" && <Pill tone="blue">Already on {brandName}</Pill>}
              {blocked && <Pill tone="slate">On another brand</Pill>}
            </label>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button
          className="btn btn-primary"
          disabled={pending || picked.length === 0}
          onClick={() =>
            start(async () => {
              const r = await confirmConnect(pendingId, picked);
              if (!r.ok) return toast(r.error, false);
              toast(r.message ?? "Connected.");
              router.push("/accounts");
            })
          }
        >
          {pending && <LoaderCircle size={15} className="animate-spin" />} Connect {picked.length || ""} {picked.length === 1 ? "account" : "accounts"}
        </button>
        <button
          className="btn btn-ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await cancelConnect(pendingId);
              router.push("/accounts");
            })
          }
        >
          Cancel
        </button>
      </div>
    </>
  );
}
