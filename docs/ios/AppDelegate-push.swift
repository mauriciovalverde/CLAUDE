// Trechos para o AppDelegate.swift do app iOS (Capacitor) do AMPARO — alertas do SOS – Invasão de Terra.
// 1) Repassa o token APNs ao plugin @capacitor/push-notifications (obrigatório para o registro funcionar).
// 2) Critical Alerts: SÓ ative depois que a Apple aprovar o entitlement
//    com.apple.developer.usernotifications.critical-alerts para o bundle br.com.familiaamparo.app.

import UIKit
import Capacitor
import UserNotifications

// Dentro da classe AppDelegate:

func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
}

func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
    NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
}

// Chame em application(_:didFinishLaunchingWithOptions:) SOMENTE com o entitlement aprovado.
// O plugin pede [.alert, .sound, .badge]; Critical Alerts exige pedir .criticalAlert explicitamente.
func pedirCriticalAlertsSeAutorizado() {
    let ENTITLEMENT_APROVADO = false   // troque para true só depois da aprovação da Apple
    guard ENTITLEMENT_APROVADO else { return }
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge, .criticalAlert]) { _, _ in }
}
