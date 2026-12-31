import { PlusSquare, Share } from 'lucide-react';

export interface SafariInstallGuardProps {
  onPreviewDemo: () => void;
  onContinueAnyway: () => void;
}

export function SafariInstallGuard({
  onPreviewDemo,
  onContinueAnyway,
}: SafariInstallGuardProps) {
  return (
    <section
      className="install-guard"
      role="region"
      aria-label="Add to Home Screen First"
    >
      <h3>Add to Home Screen First</h3>
      <p>
        On iPhone, regular Safari and Home Screen apps keep separate on-phone storage. Install SparkBin
        before pasting your API key so your key and first ideas stay right where you expect them.
      </p>
      <ol className="install-steps">
        <li>
          <Share size={15} aria-hidden="true" />
          <span>Tap the <strong>Share</strong> button in Safari’s toolbar.</span>
        </li>
        <li>
          <PlusSquare size={15} aria-hidden="true" />
          <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
        </li>
        <li>
          <span>Open SparkBin from your new Home Screen icon.</span>
        </li>
      </ol>
      <div className="button-row">
        <button type="button" className="btn btn--primary" onClick={onPreviewDemo}>
          Preview in Demo Mode
        </button>
        <button type="button" className="btn btn--ghost" onClick={onContinueAnyway}>
          Continue in browser anyway
        </button>
      </div>
    </section>
  );
}
