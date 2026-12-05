"use client";

import { useActionState, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { signIn, type SignInState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  const [email, setEmail] = useState(state.email ?? "");
  const [password, setPassword] = useState("");
  return (
    <form action={action}>
      <VStack gap={4}>
        <input type="hidden" name="next" value={next} />
        <TextInput label="Work email" htmlName="email" type="email" autoComplete="email" isRequired value={email} onChange={setEmail} placeholder="you@lookaround.in" />
        <TextInput label="Password" htmlName="password" type="password" autoComplete="current-password" isRequired value={password} onChange={setPassword} />
        {state.error && <Banner status="error" title={state.error} />}
        <Button type="submit" variant="primary" size="lg" width="100%" label="Sign in" endContent={<Icon icon={ArrowRight} size="sm" />} isLoading={pending} />
      </VStack>
    </form>
  );
}
