import ExpoModulesCore
import Foundation
import PassKit
import UIKit

/// A member's key card in Apple Wallet.
///
/// The card is made and signed on the server (the `wallet-pass` function)
/// and arrives here as a `.pkpass`, in base64 or as a file. This module does
/// three things with it, and needs no entitlement for any of them:
///
/// - `addPass` shows Apple's own Add sheet (PKAddPassesViewController) and,
///   once it is closed, says whether Wallet holds the card: true when the
///   member added it, or when it was there already; false when they
///   cancelled.
/// - `containsPass` asks Wallet whether it holds this card (the same pass
///   type and serial), from the copy the app has. Asking about a card the
///   app holds is open to every app.
/// - The view is Apple's Add to Apple Wallet button (PKAddPassButton), as
///   Apple draws it: no tint, no title, no corners of ours. Apple asks that
///   its own button be used, unchanged. The only choice made is Apple's own
///   outlined style on a dark page.
///
/// What it never does: list the cards in Wallet, or fetch or open one by
/// its type, which needs the Wallet capability in the signing profile; nor
/// read the key's chip. The profile carries no new capability for this.
public class VintageWalletModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VintageWallet")

    // Wallet is on this phone, and the phone allows adding cards (a managed
    // phone can forbid it).
    Function("isAvailable") { () -> Bool in
      return PKPassLibrary.isPassLibraryAvailable() && PKAddPassesViewController.canAddPasses()
    }

    AsyncFunction("addPass") { (pass: String, promise: Promise) in
      guard let card = Self.readPass(pass) else {
        promise.reject("ERR_PASS", "The card could not be read.")
        return
      }
      // Added before, from this phone or another: nothing to show.
      if PKPassLibrary().containsPass(card) {
        promise.resolve(true)
        return
      }
      if let open = AddPassSheet.current {
        if open.isShowing {
          promise.reject("ERR_BUSY", "Wallet is already open.")
          return
        }
        // Closed without telling its delegate: that one is done.
        open.finish()
      }
      guard let controller = PKAddPassesViewController(pass: card),
            let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_PRESENT", "Wallet could not be opened.")
        return
      }
      AddPassSheet(controller: controller, pass: card, promise: promise).present(from: presenter)
    }
    .runOnQueue(.main)

    AsyncFunction("containsPass") { (pass: String) -> Bool in
      guard let card = Self.readPass(pass) else {
        return false
      }
      return PKPassLibrary().containsPass(card)
    }

    View(VintageAddPassButtonView.self) {
      Events("onAddPass")

      Prop("dark") { (view: VintageAddPassButtonView, dark: Bool) in
        view.setDark(dark)
      }
    }
  }

  /// The card in `pass`: a `file://` URL to a `.pkpass`, or its bytes in
  /// base64. Nil when it is neither, or when PassKit cannot read it (an
  /// unsigned or damaged card).
  static func readPass(_ pass: String) -> PKPass? {
    let text = pass.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty {
      return nil
    }
    var data: Data?
    if text.hasPrefix("file://") {
      if let url = URL(string: text), url.isFileURL {
        data = try? Data(contentsOf: url)
      }
    } else {
      data = Data(base64Encoded: text, options: .ignoreUnknownCharacters)
    }
    guard let bytes = data, !bytes.isEmpty else {
      return nil
    }
    return try? PKPass(data: bytes)
  }
}

/// One Add sheet on screen, and the promise waiting on it. It is its own
/// delegate's keeper: `current` holds it until the sheet is closed, then it
/// lets go. Lives on the main thread.
///
/// The sheet is closed in one of two ways, and either answers: with its own
/// buttons, which PassKit tells its delegate; or swiped down (a page sheet,
/// iOS 13 and later), which its presentation controller tells. Answering is
/// done once, whichever comes.
private final class AddPassSheet: NSObject, PKAddPassesViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  /// The sheet on screen, if any.
  static var current: AddPassSheet?

  private let controller: PKAddPassesViewController
  private let pass: PKPass
  private var promise: Promise?

  init(controller: PKAddPassesViewController, pass: PKPass, promise: Promise) {
    self.controller = controller
    self.pass = pass
    self.promise = promise
    super.init()
    controller.delegate = self
  }

  /// Whether the sheet is on screen, or on its way.
  var isShowing: Bool {
    return controller.presentingViewController != nil || controller.isBeingPresented
  }

  func present(from presenter: UIViewController) {
    AddPassSheet.current = self
    // Before presenting, as UIKit asks: a swipe down then says it closed.
    controller.presentationController?.delegate = self
    presenter.present(controller, animated: true)
    // UIKit declines to present over a screen that is itself on its way
    // in or out, and says so only in the log: then nothing is waiting on
    // a sheet that never came.
    DispatchQueue.main.async { [weak self] in
      guard let self = self, self.promise != nil, !self.isShowing else {
        return
      }
      self.fail("ERR_PRESENT", "Wallet could not be opened.")
    }
  }

  func addPassesViewControllerDidFinish(_ controller: PKAddPassesViewController) {
    controller.dismiss(animated: true) { [weak self] in
      self?.finish()
    }
  }

  /// Swiped away. UIKit says so only for a sheet the member closed, never
  /// for the dismissal above, and `finish` answers once either way.
  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish()
  }

  /// The sheet is closed: answer whether Wallet now holds the card, once.
  func finish() {
    guard let promise = promise else {
      return
    }
    self.promise = nil
    release()
    promise.resolve(PKPassLibrary().containsPass(pass))
  }

  private func fail(_ code: String, _ message: String) {
    guard let promise = promise else {
      return
    }
    self.promise = nil
    release()
    promise.reject(code, message)
  }

  private func release() {
    controller.delegate = nil
    if AddPassSheet.current === self {
      AddPassSheet.current = nil
    }
  }
}

/// Apple's Add to Apple Wallet button, filling the view React lays out.
/// Black on paper; on a dark page, Apple's black with its white outline, so
/// it does not sink into the black. A tap is passed to JavaScript as
/// `onAddPass`, which fetches the card and opens the sheet.
final class VintageAddPassButtonView: ExpoView {
  let onAddPass = EventDispatcher()
  private let button = PKAddPassButton(addPassButtonStyle: .black)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.translatesAutoresizingMaskIntoConstraints = false
    button.addTarget(self, action: #selector(tapped), for: .touchUpInside)
    addSubview(button)
    NSLayoutConstraint.activate([
      button.topAnchor.constraint(equalTo: topAnchor),
      button.bottomAnchor.constraint(equalTo: bottomAnchor),
      button.leadingAnchor.constraint(equalTo: leadingAnchor),
      button.trailingAnchor.constraint(equalTo: trailingAnchor)
    ])
  }

  func setDark(_ dark: Bool) {
    let style: PKAddPassButtonStyle = dark ? .blackOutline : .black
    if button.addPassButtonStyle != style {
      button.addPassButtonStyle = style
    }
  }

  @objc private func tapped() {
    onAddPass()
  }
}
