import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AtentaViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// O controlador do Capacitor com o plugin do próprio app registrado. Plugin que vem de pacote
/// (npm) se registra sozinho pelo Package.swift; o que mora dentro do app precisa entrar aqui.
class AtentaViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AtentaNativoPlugin())
    }
}
