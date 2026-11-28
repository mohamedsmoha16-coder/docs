import { themeColors as c } from "../../theme.config.js";
import { r4Svg } from "../../components/dske/brand-geometry";
import { WIFI_CODE_ALPHABET, WIFI_CODE_LENGTH } from "../../shared/wifi/protocol";

/**
 * MikroTik hotspot pages (RouterOS fills $(…) variables). The router downloads them from the API itself
 * (see router-script.ts), so the venue never edits HTML by hand. No external files: they must work before login.
 * Login is PAP with username = password = the customer's code; one device per code (shared-users=1).
 */
const mark = r4Svg({ size: 56, bg: c.brand.light, bgDeep: c.brandDeep.light, copper: c.primary.light, copperLight: c.copperLight.light, rounded: true, frame: true });

const shell = (body: string, script = "") => `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dske for you · Wi-Fi</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:${c.background.light};color:${c.foreground.light};display:flex;align-items:center;justify-content:center;padding:20px}
.card{width:100%;max-width:380px;background:${c.brand.light};color:${c.onBrand.light};border-radius:26px;padding:26px 22px;box-shadow:0 18px 40px rgba(16,24,32,.25)}
.top{display:flex;align-items:center;gap:12px;margin-bottom:18px}.top b{font-size:20px}.top span{color:${c.copperLight.light}}
h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:${c.onBrandMuted.light};font-size:14.5px;line-height:1.6}
input{width:100%;direction:ltr;text-align:center;font-size:28px;letter-spacing:6px;font-weight:800;padding:14px;border-radius:16px;border:2px solid ${c.brandLine.light};background:${c.brandDeep.light};color:${c.onBrand.light};text-transform:uppercase}
input:focus{outline:none;border-color:${c.copperLight.light}}
button{width:100%;margin-top:14px;padding:15px;border:0;border-radius:16px;font-size:17px;font-weight:800;background:linear-gradient(135deg,${c.copperLight.light},${c.primary.light});color:${c.brand.light};cursor:pointer}
.err{background:${c.errorSoft.light};color:${c.error.light};border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:14px;font-weight:700}
.alt{display:block;text-align:center;margin-top:16px;color:${c.copperLight.light};font-size:14px}
.en{direction:ltr;text-align:left;margin-top:18px;padding-top:14px;border-top:1px solid ${c.brandLine.light};font-size:13px;color:${c.onBrandMuted.light}}
</style></head><body><div class="card"><div class="top">${mark}<b>Dske <span>for you</span></b></div>${body}</div>${script}</body></html>
`;

export function hotspotLoginPage(appUrl?: string) {
  const app = appUrl ? `<a class="alt" href="${appUrl}">مش معاك الكود؟ افتح تطبيق Dske for you وابدأ السيشن</a>` : "";
  const allowed = `[^${WIFI_CODE_ALPHABET}]`;
  return shell(
    `<h1>اكتب كود الإنترنت</h1>
<p>الكود بيظهر في التطبيق أول ما تبدأ السيشن. الإنترنت شغال طول ما السيشن شغالة.</p>
$(if error)<div class="err">الكود غلط أو وقته خلص — اتأكد منه في التطبيق أو اسأل الاستقبال.</div>$(endif)
<form name="login" action="$(link-login-only)" method="post" onsubmit="return go()">
<input type="hidden" name="username"><input type="hidden" name="password">
<input type="hidden" name="dst" value="$(link-orig)"><input type="hidden" name="popup" value="true">
<input id="code" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" placeholder="ABCD2345" aria-label="كود الإنترنت" autofocus>
<button type="submit">ادخل على الإنترنت</button>
</form>${app}
<div class="en">Type the internet code shown in the Dske app while your session is running.</div>`,
    `<script>
var f=document.login,i=document.getElementById("code");
i.oninput=function(){i.value=i.value.toUpperCase().replace(/${allowed}/g,"").slice(0,${WIFI_CODE_LENGTH});};
function go(){if(i.value.length!==${WIFI_CODE_LENGTH}){i.focus();return false;}f.username.value=i.value;f.password.value=i.value;return true;}
</script>`,
  );
}

/** Shown right after a successful login; sends the customer back where they were going. */
export function hotspotLoggedInPage() {
  return shell(
    `<h1>أنت متصل بالإنترنت ✓</h1>
<p>الإنترنت شغال لحد ما السيشن تخلص. لو قفلت السيشن من التطبيق، الإنترنت بيقفل لوحده.</p>
<a class="alt" href="$(link-redirect)">كمّل</a>
<div class="en">You're online until your session ends.</div>`,
    `<script>setTimeout(function(){location.href="$(link-redirect)";},2500);</script>`,
  );
}
