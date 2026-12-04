# App Android do AMPARO

App Android (Capacitor) que abre https://familiaamparo.com.br em tela cheia. Como carrega o site ao vivo, toda atualização do site já aparece no app, sem gerar APK novo.

O APK é gerado sozinho pelo workflow `.github/workflows/apk.yml` (ao mudar algo nesta pasta ou manualmente em Actions → "Gerar APK Android") e publicado em:
https://github.com/mauriciovalverde/CLAUDE/releases/download/app-android/amparo.apk

## Push nativo (alertas do SOS – Invasão de Terra)

Com o segredo `GOOGLE_SERVICES_JSON` no repositório, o APK sai com Firebase Cloud Messaging, permissão de notificação (Android 13+), canal `critical_alerts` e som `resources/sos_alert.wav`. Sem o segredo, o APK é gerado sem push. Detalhes em `docs/SOS-INVASAO-TERRA.md`.
