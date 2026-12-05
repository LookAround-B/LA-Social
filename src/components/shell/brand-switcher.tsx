"use client";

import { useTransition } from "react";
import { Check, Layers } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { switchBrand } from "@/actions/session";
import { BrandDot } from "@/components/ui";

export type SwitcherBrand = { id: string; name: string; color: string; org: string; role: string };

export function BrandSwitcher({ brands, currentId }: { brands: SwitcherBrand[]; currentId: string | null }) {
  const [pending, start] = useTransition();
  const current = brands.find((b) => b.id === currentId) ?? null;
  const pick = (id: string) => start(() => switchBrand(id));
  const orgs = [...new Set(brands.map((b) => b.org))];

  return (
    <DropdownMenu
      menuWidth={280}
      button={{
        label: current ? current.name : brands.length ? "All brands" : "No brands yet",
        icon: current ? <BrandDot color={current.color} size={10} /> : <Icon icon={Layers} size="sm" />,
        isDisabled: brands.length === 0,
        isLoading: pending,
      }}
    >
      {brands.length > 1 && <DropdownMenuItem icon={<Icon icon={Layers} size="sm" />} label="All brands" endContent={!current && <Icon icon={Check} size="sm" />} onClick={() => pick("all")} />}
      {orgs.map((org) => (
        <DropdownMenuGroup key={org} title={org}>
          {brands
            .filter((b) => b.org === org)
            .map((b) => (
              <DropdownMenuItem
                key={b.id}
                icon={<BrandDot color={b.color} size={10} />}
                label={b.name}
                description={b.role}
                endContent={current?.id === b.id && <Icon icon={Check} size="sm" />}
                onClick={() => pick(b.id)}
              />
            ))}
        </DropdownMenuGroup>
      ))}
    </DropdownMenu>
  );
}
