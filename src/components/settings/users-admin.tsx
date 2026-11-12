"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, LoaderCircle, UserPlus, X } from "lucide-react";
import type { Role } from "@prisma/client";
import { inviteUser, removeMembership, resetPassword, setMembershipRole, setUserActive } from "@/actions/admin";
import { toast } from "@/lib/toast";
import { Initials, Pill } from "@/components/ui";

export type UserRow = {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "INVITED" | "DEACTIVATED";
  isSuperAdmin: boolean;
  lastLogin: string | null;
  isSelf: boolean;
  manageable: boolean;
  memberships: { id: string; role: Role; scopeLabel: string; editable: boolean }[];
};

export type ScopeOption = { orgId: string; brandId: string | null; label: string };

const ROLES: { id: Role; label: string }[] = [
  { id: "ADMIN", label: "Admin" },
  { id: "CONTENT_MANAGER", label: "Content Manager" },
  { id: "VIEWER", label: "Viewer" },
];

export function UsersAdmin({ users, scopes }: { users: UserRow[]; scopes: ScopeOption[] }) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [secret, setSecret] = useState<{ name: string; password: string } | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast(r.error ?? "That didn't work.", false);
      else {
        toast(r.message ?? "Done.");
        router.refresh();
      }
    });

  return (
    <div className="space-y-[18px]">
      {secret && (
        <div className="card card-pad flex flex-wrap items-center gap-3 border-[#BFDBFE] bg-[#EFF6FF] dark:border-blue-900 dark:bg-blue-950/30">
          <KeyRound size={18} className="text-primary" />
          <div className="min-w-0 flex-1 text-[13px]">
            Temporary password for <strong>{secret.name}</strong>: <code className="rounded bg-white px-2 py-0.5 font-mono text-[13px] dark:bg-black/30">{secret.password}</code>
            <div className="text-[12px] text-ink-2">Share it privately. They should change it after first sign-in. It won&apos;t be shown again.</div>
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => navigator.clipboard.writeText(secret.password).then(() => toast("Copied."))}>
            <Copy size={13} /> Copy
          </button>
          <button className="btn btn-ghost btn-icon h-8 w-8" onClick={() => setSecret(null)} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}

      {scopes.length > 0 &&
        (inviting ? (
          <InviteForm
            scopes={scopes}
            onCancel={() => setInviting(false)}
            onDone={(name, password) => {
              setInviting(false);
              if (password) setSecret({ name, password });
              router.refresh();
            }}
          />
        ) : (
          <button className="btn btn-primary" onClick={() => setInviting(true)}>
            <UserPlus size={15} /> Invite someone
          </button>
        ))}

      <div className="card overflow-hidden">
        <div className="list-head hidden grid-cols-[1.3fr_1.7fr_150px] gap-4 px-6 py-3 lg:grid">
          <span>Person</span>
          <span>Access</span>
          <span className="text-right">Actions</span>
        </div>
        {users.map((u) => (
          <div key={u.id} className="list-row grid grid-cols-1 gap-3 px-6 py-4 lg:grid-cols-[1.3fr_1.7fr_150px] lg:items-start lg:gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <Initials name={u.name} size={36} color={u.status === "DEACTIVATED" ? "#9499AE" : undefined} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                  {u.name} {u.isSelf && <span className="text-[11px] font-medium text-muted">(you)</span>}
                  {u.status === "INVITED" && <Pill tone="amber">Invited</Pill>}
                  {u.status === "DEACTIVATED" && <Pill tone="slate">Deactivated</Pill>}
                </div>
                <div className="truncate text-[12px] text-muted">
                  {u.email} · {u.lastLogin ? `last seen ${u.lastLogin}` : "never signed in"}
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              {u.isSuperAdmin && <Pill tone="violet">Super Admin · everything</Pill>}
              {u.memberships.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                  {m.editable ? (
                    <select className="select w-auto py-1 pl-2.5 text-[12.5px]" value={m.role} disabled={pending} onChange={(e) => run(() => setMembershipRole(m.id, e.target.value as Role))}>
                      {ROLES.map((r) => (
                        <option key={r.id} value={r.id}>{r.label}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-semibold">{ROLES.find((r) => r.id === m.role)?.label}</span>
                  )}
                  <span className="text-ink-2">on {m.scopeLabel}</span>
                  {m.editable && (
                    <button className="text-muted hover:text-danger" disabled={pending} onClick={() => window.confirm("Remove this access?") && run(() => removeMembership(m.id))} aria-label="Remove access">
                      <X size={14} />
                    </button>
                  )}
                </div>
              ))}
              {!u.isSuperAdmin && u.memberships.length === 0 && <span className="text-[12.5px] text-muted">No access</span>}
            </div>
            <div className="flex flex-wrap gap-1.5 lg:justify-end">
              {u.manageable && (
                <>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={pending}
                    onClick={() =>
                      window.confirm(`Reset ${u.name}'s password? They'll be signed out everywhere.`) &&
                      start(async () => {
                        const r = await resetPassword(u.id);
                        if (!r.ok) return toast(r.error, false);
                        setSecret({ name: u.name, password: r.data!.tempPassword });
                      })
                    }
                  >
                    Reset password
                  </button>
                  {u.status === "DEACTIVATED" ? (
                    <button className="btn btn-outline btn-sm" disabled={pending} onClick={() => run(() => setUserActive(u.id, true))}>
                      Reactivate
                    </button>
                  ) : (
                    <button className="btn btn-danger btn-sm" disabled={pending} onClick={() => window.confirm(`Deactivate ${u.name}? They're signed out immediately.`) && run(() => setUserActive(u.id, false))}>
                      Deactivate
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function InviteForm({ scopes, onCancel, onDone }: { scopes: ScopeOption[]; onCancel: () => void; onDone: (name: string, password: string | null) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("CONTENT_MANAGER");
  const [scope, setScope] = useState(0);
  const [pending, start] = useTransition();
  return (
    <form
      className="card card-pad grid grid-cols-1 items-end gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1.2fr_170px_1.3fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await inviteUser({ name, email, role, scope: { orgId: scopes[scope].orgId, brandId: scopes[scope].brandId } });
          if (!r.ok) return toast(r.error, false);
          toast(r.message ?? "Invited.");
          onDone(name, r.data?.tempPassword ?? null);
        });
      }}
    >
      <div>
        <label className="label">Name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
      </div>
      <div>
        <label className="label">Work email</label>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="name@lookaround.in" />
      </div>
      <div>
        <label className="label">Role</label>
        <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">On</label>
        <select className="select" value={scope} onChange={(e) => setScope(Number(e.target.value))}>
          {scopes.map((s, i) => (
            <option key={i} value={i}>{s.label}</option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" />} Invite
        </button>
      </div>
    </form>
  );
}
