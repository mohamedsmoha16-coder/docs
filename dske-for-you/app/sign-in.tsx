import { router } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, Text } from "react-native";

import { BrandMark, Button, Card, Field, Header, Notice, Screen, Segmented, useT } from "@/components/dske";
import { EXTERNAL_LOGIN, startOAuthLogin } from "@/constants/oauth";
import { useColors } from "@/hooks/use-colors";
import * as Auth from "@/lib/_core/auth";
import { APP_VARIANT, VARIANT_HOME } from "@/lib/app-variant";
import { trpc } from "@/lib/trpc";

type Mode = "signIn" | "register" | "code";

/** Venue accounts: mobile number + password on the venue's server (works without any external login service). */
export default function SignInScreen() {
  const c = useColors();
  const { t, err, align } = useT();
  const utils = trpc.useUtils();
  const [mode, setMode] = useState<Mode>("signIn");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<unknown>(null); // translated at render, so switching language re-translates it

  const done = async (result: { sessionToken: string; user: Auth.User }) => {
    if (Platform.OS !== "web") await Auth.setSessionToken(result.sessionToken); // the web keeps the server's cookie
    await Auth.setUserInfo(result.user);
    await utils.invalidate();
    if (router.canGoBack()) router.back();
    else router.replace(VARIANT_HOME[APP_VARIANT]);
  };
  const options = { onSuccess: (r: { sessionToken: string; user: Auth.User }) => void done(r), onError: (e: unknown) => setError(e) };
  const login = trpc.auth.login.useMutation(options);
  const register = trpc.auth.register.useMutation(options);
  const recover = trpc.auth.resetWithCode.useMutation(options);
  const busy = login.isPending || register.isPending || recover.isPending;
  const ready = phone.trim() && password && (mode === "signIn" || (mode === "register" ? name.trim() : code.trim()));
  const switchTo = (m: Mode) => { setMode(m); setError(null); setPassword(""); };

  const submit = () => {
    if (!ready || busy) return;
    setError(null);
    if (mode === "signIn") login.mutate({ phone, password });
    else if (mode === "register") register.mutate({ name, phone, password });
    else recover.mutate({ phone, code, password });
  };

  return (
    <Screen>
      <Header title={t("accountTitle")} />
      <Card>
        <BrandMark size={52} />
        <Text style={{ fontSize: 14.5, lineHeight: 22, color: c.foreground, textAlign: align }}>{t("accountHint")}</Text>
        {mode === "code" ? (
          <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: "900", color: c.foreground, textAlign: align }}>{t("accountCodeTitle")}</Text>
        ) : (
          <Segmented<Mode>
            value={mode}
            onChange={switchTo}
            options={[{ value: "signIn", label: t("accountModeSignIn"), icon: "log-in-outline" }, { value: "register", label: t("accountModeRegister"), icon: "person-add-outline" }]}
          />
        )}
        {mode === "register" ? <Field label={t("accountName")} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" /> : null}
        <Field label={t("accountPhone")} value={phone} onChangeText={setPhone} placeholder="01xxxxxxxxx" keyboardType="phone-pad" autoComplete="tel" ltr />
        {mode === "code" ? <Field label={t("accountCode")} value={code} onChangeText={setCode} placeholder="abcd2345" autoComplete="one-time-code" ltr /> : null}
        <Field
          label={t(mode === "code" ? "newPassword" : "accountPassword")}
          value={password}
          onChangeText={setPassword}
          secure={!show}
          ltr
          autoComplete={mode === "signIn" ? "password" : "new-password"}
          hint={mode === "signIn" ? undefined : t("accountPasswordHint")}
          onSubmit={submit}
          trailing={
            <Pressable accessibilityRole="button" accessibilityLabel={t(show ? "accountHidePassword" : "accountShowPassword")} onPress={() => setShow((v) => !v)} hitSlop={10}>
              <Text style={{ color: c.primaryText, fontWeight: "800", fontSize: 13 }}>{t(show ? "accountHidePassword" : "accountShowPassword")}</Text>
            </Pressable>
          }
        />
        {error ? <Notice text={err(error)} tone="error" /> : null}
        <Button label={t(mode === "signIn" ? "accountSignInAction" : mode === "register" ? "accountRegisterAction" : "accountCodeAction")} icon={mode === "register" ? "person-add-outline" : mode === "code" ? "key-outline" : "log-in-outline"} disabled={!ready} loading={busy} onPress={submit} />
        {mode === "signIn" ? (
          <>
            <Text style={{ fontSize: 13, lineHeight: 20, color: c.muted, textAlign: align }}>{t("accountForgot")}</Text>
            <Button label={t("accountHaveCode")} variant="ghost" size="sm" icon="key-outline" onPress={() => switchTo("code")} />
          </>
        ) : mode === "code" ? <Button label={t("back")} variant="ghost" size="sm" onPress={() => switchTo("signIn")} /> : null}
        {EXTERNAL_LOGIN ? <Button label={t("accountExternal")} variant="secondary" size="md" onPress={() => void startOAuthLogin()} /> : null}
      </Card>
    </Screen>
  );
}
