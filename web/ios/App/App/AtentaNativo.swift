import Capacitor
import UIKit
import UniformTypeIdentifiers

/// O que o site não consegue fazer sozinho, e só isso. Tudo que dá pra fazer no site continua no
/// site: ele atualiza a cada deploy, e o que mora aqui só muda com versão nova na App Store.
///
/// Do lado do site, quem chama é `web/src/lib/nativo.ts`.
@objc(AtentaNativoPlugin)
public class AtentaNativoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AtentaNativoPlugin"
    public let jsName = "AtentaNativo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "instagramDisponivel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "abrirStoryNoInstagram", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compartilharArquivo", returnType: CAPPluginReturnPromise)
    ]

    /// O esquema que a Meta documenta para "Compartilhar no Story". Precisa estar em
    /// LSApplicationQueriesSchemes (Info.plist), senão o canOpenURL responde não mesmo com o
    /// Instagram instalado.
    private static let esquemaDoStory = "instagram-stories://share"

    @objc func instagramDisponivel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let url = URL(string: Self.esquemaDoStory)
            call.resolve(["disponivel": url.map { UIApplication.shared.canOpenURL($0) } ?? false])
        }
    }

    /// Abre o editor de Story do Instagram já com a foto ou o vídeo carregado. A pessoa põe a música
    /// e as figurinhas lá, que é o que a API de publicação não faz, e posta.
    ///
    /// O arquivo vai pela área de transferência, que é como a Meta documenta, e com prazo de 5
    /// minutos (o exemplo da Meta), pra não ficar ali depois. O identificador é o ID do app da Meta:
    /// desde 2023, sem ele o Instagram responde que o app "não aceita compartilhar no Story".
    @objc func abrirStoryNoInstagram(_ call: CAPPluginCall) {
        guard let url = Self.urlSegura(call.getString("url")) else {
            call.reject("Endereço do arquivo inválido.", "INVALIDO")
            return
        }
        // Só algarismos de 0 a 9: o ID entra cru no endereço. `isNumber` sozinho aceitaria "½" e
        // algarismos de outras escritas.
        guard let appId = call.getString("appId"), !appId.isEmpty, appId.allSatisfy({ $0.isASCII && $0.isNumber }),
              let destino = URL(string: "\(Self.esquemaDoStory)?source_application=\(appId)") else {
            call.reject("Falta o ID do app da Meta.", "SEM_APP_ID")
            return
        }
        // A chave do vídeo não aparece no exemplo da Meta (só a da imagem), embora a tabela de lá
        // liste "vídeo de fundo". É a que as bibliotecas de compartilhamento usam.
        let chave = (call.getBool("video") ?? false)
            ? "com.instagram.sharedSticker.backgroundVideo"
            : "com.instagram.sharedSticker.backgroundImage"
        // A nota da pessoa (a música, quem marcar) vai junto, como texto. Pôr o arquivo na área de
        // transferência apaga o que estava copiado, e sem isto o "Copiar" da nota se perderia no
        // caminho; assim, segurar no campo de texto do Story e colar traz a nota.
        let nota = call.getString("nota") ?? ""

        Self.baixar(url) { resultado in
            switch resultado {
            case .failure:
                call.reject("Não deu pra baixar o arquivo.", "DOWNLOAD")
            case .success(let dados):
                DispatchQueue.main.async {
                    guard UIApplication.shared.canOpenURL(destino) else {
                        call.reject("O Instagram não está instalado neste iPhone.", "SEM_INSTAGRAM")
                        return
                    }
                    var item: [String: Any] = [chave: dados]
                    if !nota.isEmpty {
                        item[UTType.utf8PlainText.identifier] = nota
                    }
                    UIPasteboard.general.setItems(
                        [item],
                        options: [.expirationDate: Date().addingTimeInterval(5 * 60)]
                    )
                    UIApplication.shared.open(destino, options: [:]) { abriu in
                        if abriu {
                            call.resolve()
                        } else {
                            call.reject("O Instagram não abriu.", "NAO_ABRIU")
                        }
                    }
                }
            }
        }
    }

    /// A folha de compartilhar do sistema com o arquivo. É o caminho do vídeo de mais de 20s, que o
    /// "Abrir no Instagram" não leva, e de quem quer salvar o arquivo na galeria.
    ///
    /// Existe porque o `navigator.share` com arquivo não é garantido no WebView do app, e um botão
    /// que às vezes não faz nada é pior que nenhum.
    @objc func compartilharArquivo(_ call: CAPPluginCall) {
        guard let url = Self.urlSegura(call.getString("url")) else {
            call.reject("Endereço do arquivo inválido.", "INVALIDO")
            return
        }
        // Só o último pedaço do nome, sem barra: o nome vem do site e vira caminho de arquivo aqui.
        let nome = (call.getString("nome") ?? "").split(separator: "/").last.map(String.init) ?? ""
        let nomeDoArquivo = nome.isEmpty ? url.lastPathComponent : nome

        Self.baixar(url) { resultado in
            switch resultado {
            case .failure:
                call.reject("Não deu pra baixar o arquivo.", "DOWNLOAD")
            case .success(let dados):
                let local = FileManager.default.temporaryDirectory.appendingPathComponent(nomeDoArquivo)
                do {
                    try dados.write(to: local, options: .atomic)
                } catch {
                    call.reject("Não deu pra preparar o arquivo.", "ARQUIVO", error)
                    return
                }
                DispatchQueue.main.async { [weak self] in
                    guard let vc = self?.bridge?.viewController else {
                        call.reject("A tela do app não está pronta.", "SEM_TELA")
                        return
                    }
                    let folha = UIActivityViewController(activityItems: [local], applicationActivities: nil)
                    // No iPad a folha é um balão e precisa de um ponto de origem, senão o app fecha.
                    if let balao = folha.popoverPresentationController {
                        balao.sourceView = vc.view
                        balao.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 0, height: 0)
                        balao.permittedArrowDirections = []
                    }
                    folha.completionWithItemsHandler = { _, concluido, _, _ in
                        try? FileManager.default.removeItem(at: local)
                        call.resolve(["concluido": concluido])
                    }
                    vc.present(folha, animated: true)
                }
            }
        }
    }

    // MARK: - Apoio

    /// Só https. O arquivo vem do armazenamento público do ATENTA, e este plugin não deve virar um
    /// "baixe qualquer coisa" pra quem conseguir chamá-lo.
    private static func urlSegura(_ texto: String?) -> URL? {
        guard let texto = texto, let url = URL(string: texto), url.scheme == "https", url.host != nil else {
            return nil
        }
        return url
    }

    private static func baixar(_ url: URL, _ pronto: @escaping (Result<Data, Error>) -> Void) {
        URLSession.shared.dataTask(with: url) { dados, resposta, erro in
            if let erro = erro {
                pronto(.failure(erro))
                return
            }
            let status = (resposta as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status), let dados = dados, !dados.isEmpty else {
                pronto(.failure(URLError(.badServerResponse)))
                return
            }
            pronto(.success(dados))
        }.resume()
    }
}
