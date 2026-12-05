"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, UserPlus, X } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import type { Role } from "@prisma/client";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { inviteUser, removeMembership, resetPassword, setMembershipRole, setUserActive } from "@/actions/admin";
import { toast } from "@/lib/toast";
import { Initials, Pill } from "@/components/ui";
import { StackItem } from "@astryxdesign/core/Stack";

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

const ROLES: { value: Role; label: string }[] = [
  { value: "ADMIN", label: "Admin" },
  { value: "CONTENT_MANAGER", label: "Content Manager" },
  { value: "VIEWER", label: "Viewer" },
];

type Ask = { title: string; description: string; actionLabel: string; onYes: () => void };

export function UsersAdmin({ users, scopes }: { users: UserRow[]; scopes: ScopeOption[] }) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [secret, setSecret] = useState<{ name: string; password: string } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      setAsk(null);
      const r = await fn();
      if (!r.ok) toast(r.error ?? "That didn't work.", false);
      else {
        toast(r.message ?? "Done.");
        router.refresh();
      }
    });

  return (
    <VStack gap={4}>
      {secret && (
        <Banner
          status="info"
          icon={<Icon icon={KeyRound} size="md" />}
          isDismissable
          onDismiss={() => setSecret(null)}
          title={
            <>
              Temporary password for <strong>{secret.name}</strong>: <Code>{secret.password}</Code>
            </>
          }
          description="Share it privately. They should change it after first sign-in. It won't be shown again."
          endContent={<Button size="sm" label="Copy" icon={<Icon icon={Copy} size="xsm" />} onClick={() => navigator.clipboard.writeText(secret.password).then(() => toast("Copied."))} />}
        />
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
          <HStack>
            <Button variant="primary" label="Invite someone" icon={<Icon icon={UserPlus} size="sm" />} onClick={() => setInviting(true)} />
          </HStack>
        ))}

      <Card padding={0}>
        <Table verticalAlign="top">
          <TableHeader>
            <TableRow>
              <TableHeaderCell>Person</TableHeaderCell>
              <TableHeaderCell>Access</TableHeaderCell>
              <TableHeaderCell>Actions</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <HStack gap={3} align="center">
                    <Initials name={u.name} size={36} />
                    <StackItem size="fill"><VStack gap={0}>
                      <HStack gap={2} align="center" wrap="wrap">
                        <Text weight="semibold">{u.name}</Text>
                        {u.isSelf && <Text type="supporting">(you)</Text>}
                        {u.status === "INVITED" && <Pill tone="amber">Invited</Pill>}
                        {u.status === "DEACTIVATED" && <Pill tone="slate">Deactivated</Pill>}
                      </HStack>
                      <Text type="supporting" maxLines={1}>
                        {u.email} · {u.lastLogin ? `last seen ${u.lastLogin}` : "never signed in"}
                      </Text>
                    </VStack></StackItem>
                  </HStack>
                </TableCell>
                <TableCell>
                  <VStack gap={1.5}>
                    {u.isSuperAdmin && <Pill tone="violet">Super Admin · everything</Pill>}
                    {u.memberships.map((m) => (
                      <HStack key={m.id} gap={2} align="center" wrap="wrap">
                        {m.editable ? (
                          <Selector
                            label={`Role on ${m.scopeLabel}`}
                            isLabelHidden
                            size="sm"
                            width={170}
                            value={m.role}
                            isDisabled={pending}
                            onChange={(v) => v && run(() => setMembershipRole(m.id, v as Role))}
                            options={ROLES}
                          />
                        ) : (
                          <Text weight="semibold">{ROLES.find((r) => r.value === m.role)?.label}</Text>
                        )}
                        <Text color="secondary">on {m.scopeLabel}</Text>
                        {m.editable && (
                          <IconButton
                            variant="ghost"
                            size="sm"
                            label="Remove access"
                            icon={<Icon icon={X} size="sm" />}
                            isDisabled={pending}
                            onClick={() => setAsk({ title: "Remove this access?", description: `${u.name} loses their role on ${m.scopeLabel}.`, actionLabel: "Remove access", onYes: () => run(() => removeMembership(m.id)) })}
                          />
                        )}
                      </HStack>
                    ))}
                    {!u.isSuperAdmin && u.memberships.length === 0 && <Text type="supporting">No access</Text>}
                  </VStack>
                </TableCell>
                <TableCell>
                  {u.manageable && (
                    <HStack gap={1.5} wrap="wrap">
                      <Button
                        size="sm"
                        label="Reset password"
                        isDisabled={pending}
                        onClick={() =>
                          setAsk({
                            title: `Reset ${u.name}'s password?`,
                            description: "They'll be signed out everywhere.",
                            actionLabel: "Reset password",
                            onYes: () =>
                              start(async () => {
                                setAsk(null);
                                const r = await resetPassword(u.id);
                                if (!r.ok) return toast(r.error, false);
                                setSecret({ name: u.name, password: r.data!.tempPassword });
                              }),
                          })
                        }
                      />
                      {u.status === "DEACTIVATED" ? (
                        <Button size="sm" label="Reactivate" isDisabled={pending} onClick={() => run(() => setUserActive(u.id, true))} />
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          label="Deactivate"
                          isDisabled={pending}
                          onClick={() => setAsk({ title: `Deactivate ${u.name}?`, description: "They're signed out immediately.", actionLabel: "Deactivate", onYes: () => run(() => setUserActive(u.id, false)) })}
                        />
                      )}
                    </HStack>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <AlertDialog
        isOpen={!!ask}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask?.title ?? ""}
        description={ask?.description ?? ""}
        actionLabel={ask?.actionLabel ?? "Confirm"}
        isActionLoading={pending}
        onAction={() => ask?.onYes()}
      />
    </VStack>
  );
}

function InviteForm({ scopes, onCancel, onDone }: { scopes: ScopeOption[]; onCancel: () => void; onDone: (name: string, password: string | null) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("CONTENT_MANAGER");
  const [scope, setScope] = useState("0");
  const [pending, start] = useTransition();
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const s = scopes[Number(scope)];
            const r = await inviteUser({ name, email, role, scope: { orgId: s.orgId, brandId: s.brandId } });
            if (!r.ok) return toast(r.error, false);
            toast(r.message ?? "Invited.");
            onDone(name, r.data?.tempPassword ?? null);
          });
        }}
      >
        <Grid columns={{ minWidth: 200, max: 4 }} gap={3} align="end">
          <TextInput label="Name" isRequired value={name} onChange={setName} />
          <TextInput label="Work email" type="email" isRequired value={email} onChange={setEmail} placeholder="name@lookaround.in" />
          <Selector label="Role" value={role} onChange={(v) => v && setRole(v as Role)} options={ROLES} />
          <Selector label="On" value={scope} onChange={(v) => v && setScope(v)} options={scopes.map((s, i) => ({ value: String(i), label: s.label }))} />
        </Grid>
        <HStack gap={2} justify="end" paddingBlockStart={3}>
          <Button variant="ghost" label="Cancel" onClick={onCancel} />
          <Button type="submit" variant="primary" label="Invite" isLoading={pending} />
        </HStack>
      </form>
    </Card>
  );
}
