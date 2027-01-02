import UIKit
import UIKit.UIGestureRecognizerSubclass

/// Swiping in from the screen's left edge takes the page a step back, as Android's own gesture does (docs/ios.md#返回), while the page has
/// one to take. A disc with an arrow comes out of the edge beside the finger; let go once it is out, it goes back, and not once the finger has
/// taken it in again. Native, as the page hears nothing of a finger on a plugin's frame, and could not keep the browser from scrolling.
final class EdgeBack: NSObject, UIGestureRecognizerDelegate {
    /// How far the finger goes for a step.
    private static let far: CGFloat = 64
    private static let size: CGFloat = 40

    /// Not stopped by WebKit's own, which once a page keeps a touch from scrolling, as the one under a dialog does, has every other fail.
    private final class Pan: UIScreenEdgePanGestureRecognizer {
        override func canBePrevented(by _: UIGestureRecognizer) -> Bool { false }
    }

    private let pan = Pan()
    private let disc = UIView(frame: CGRect(x: 0, y: 0, width: size, height: size))
    private weak var page: UIView?
    private let passed: () -> Void
    private let went: () -> Void
    private var out = false

    /// Over `page`: `passed` as the finger has gone far enough, each time it does, and `went` as it is let go there.
    init(_ page: UIView, passed: @escaping () -> Void, went: @escaping () -> Void) {
        (self.page, self.passed, self.went) = (page, passed, went)
        super.init()
        pan.edges = .left
        pan.isEnabled = false
        pan.delegate = self
        pan.addTarget(self, action: #selector(moved))
        // As a toast: the same over light pages and dark ones.
        disc.backgroundColor = UIColor(white: 0.2, alpha: 0.92)
        disc.layer.cornerRadius = Self.size / 2
        let arrow = UIImageView(image: UIImage(systemName: "chevron.backward", withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .semibold)))
        arrow.tintColor = .white
        arrow.center = CGPoint(x: Self.size / 2 - 1, y: Self.size / 2)
        disc.addSubview(arrow)
        disc.isUserInteractionEnabled = false
        disc.isAccessibilityElement = false
    }

    /// Whether the page has a step to take.
    var steps = false {
        didSet {
            if pan.view == nil { page?.window?.addGestureRecognizer(pan) }
            pan.isEnabled = steps
        }
    }

    /// Not with something else over the page, as the picker of files.
    func gestureRecognizerShouldBegin(_: UIGestureRecognizer) -> Bool { page?.window?.rootViewController?.presentedViewController == nil }

    /// What scrolls waits to see whether it is this.
    func gestureRecognizer(_: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool { other is UIPanGestureRecognizer }

    @objc private func moved() {
        guard let page else { return }
        let way = max(0, pan.translation(in: page).x)
        switch pan.state {
        case .began:
            letGo(of: page)
            out = false
            disc.layer.removeAllAnimations()
            page.addSubview(disc)
            place(way, in: page)
        case .changed:
            let was = out
            out = way >= Self.far
            if out != was {
                if out { passed() }
                UIView.animate(withDuration: 0.15) { self.disc.transform = self.out ? CGAffineTransform(scaleX: 1.15, y: 1.15) : .identity }
            }
            place(way, in: page)
        default:
            // A flick too, as in the page (ui/swipe.ts).
            let goes = pan.state == .ended && (out || (way > 30 && pan.velocity(in: page).x > 500))
            if goes { went() }
            UIView.animate(withDuration: 0.2, delay: 0, options: .beginFromCurrentState) {
                self.disc.alpha = 0
                self.disc.transform = .identity
                self.disc.center.x = goes ? self.disc.center.x : -Self.size / 2
            } completion: { _ in
                if self.pan.state == .possible { self.disc.removeFromSuperview() }
            }
        }
    }

    /// The disc out of the edge as far as the finger has gone `way`, all out with it far enough, beside it.
    private func place(_ way: CGFloat, in page: UIView) {
        let share = min(1, way / Self.far)
        disc.alpha = share
        disc.center = CGPoint(x: -Self.size / 2 + (Self.size + 12) * share, y: pan.location(in: page).y)
    }

    /// The page's touch goes, as when the system takes one: what it had begun there, such as swiping the row, is off. WebKit hands the page its
    /// touches by recognizers of its own, which this one being recognized doesn't stop.
    private func letGo(of page: UIView) {
        for part in page.subviews.flatMap({ [$0] + $0.subviews }) {
            for recognizer in part.gestureRecognizers ?? [] where recognizer.isEnabled {
                recognizer.isEnabled = false
                recognizer.isEnabled = true
            }
        }
    }
}
