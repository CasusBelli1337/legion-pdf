/**
 * About Legion PDF: the version, and the three things a free program owes the
 * people who use it – where its source code is (the AGPL asks that this be
 * easy to find), the licenses of everything it bundles, and what it sends.
 */

import { SPACE, TYPE } from '@renderer/components/panel';
import { useEffect, useState } from 'react';
import { Code, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { PRODUCT_NAME, SOURCE_CODE_URL } from '@shared/product';
import type { AppVersionInfo } from '@shared/types';
import { checkForUpdatesFromMenu } from '@renderer/features/update';
import { openNotices, openPrivacy, openSourceCode } from './about-actions';

interface AboutLinkProps {
  icon: LucideIcon;
  label: string;
  detail: string;
  onClick(): void;
}

function AboutLink({ icon: Icon, label, detail, onClick }: AboutLinkProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-armory-interactive"
    >
      <Icon size={16} className="mt-0.5 shrink-0 text-brand-400" aria-hidden />
      <span className="min-w-0">
        <span className={`block ${TYPE.item}`}>{label}</span>
        <span className={`block break-words ${TYPE.help}`}>{detail}</span>
      </span>
    </button>
  );
}

function useVersion(): AppVersionInfo | null {
  const [version, setVersion] = useState<AppVersionInfo | null>(null);
  useEffect(() => {
    let live = true;
    window.librarius.app
      .version()
      .then((info) => live && setVersion(info))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return version;
}

function versionLine(version: AppVersionInfo | null): string {
  if (version === null) return 'Reading the version…';
  return `Version ${version.app} (Electron ${version.electron}, Chromium ${version.chrome})`;
}

export function AboutPanel() {
  const version = useVersion();
  const notices = version?.noticesPath ?? null;
  return (
    <div className={SPACE.panel}>
      <div>
        <h3 className={TYPE.display}>{PRODUCT_NAME}</h3>
        <p className={TYPE.help}>{versionLine(version)}</p>
      </div>
      <p className={TYPE.body}>
        Free and open source under the GNU Affero General Public License, version 3. Anyone may
        read, check, change and share its code.
      </p>
      <div className="flex flex-col gap-0.5">
        <AboutLink
          icon={Code}
          label="Source code"
          detail={SOURCE_CODE_URL}
          onClick={openSourceCode}
        />
        <AboutLink
          icon={FileText}
          label="Licenses"
          detail={
            notices === null
              ? 'The list of licenses is missing from this copy.'
              : 'The licenses of everything this program includes'
          }
          onClick={() => notices !== null && openNotices(notices)}
        />
        <AboutLink
          icon={ShieldCheck}
          label="Privacy"
          detail="What this program sends, when, and where"
          onClick={openPrivacy}
        />
        <AboutLink
          icon={RefreshCw}
          label="Check for updates"
          detail="Ask GitHub whether a newer version is out"
          onClick={() => void checkForUpdatesFromMenu()}
        />
      </div>
    </div>
  );
}
