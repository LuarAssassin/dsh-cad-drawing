import type { DeepLinkTarget } from "../../shared/deep-link.ts";
import type {
  DesktopAppStatus,
  OpenDesktopResult,
} from "../../shared/types.ts";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildMiaotuDeepLink } from "../../shared/deep-link.ts";
import {
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  MiaotuPluginError,
} from "../../shared/types.ts";

export interface DesktopAppManagerOptions {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  existsSyncFn?: (filePath: string) => boolean;
  launchUriFn?: (
    uri: string,
    appPath: string,
    platform: NodeJS.Platform,
  ) => Promise<void>;
}

export function getDesktopAppCandidates(
  platform: NodeJS.Platform,
  homeDir: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (platform === "darwin") {
    return [
      "/Applications/Miaotu.app",
      path.join(homeDir, "Applications", "Miaotu.app"),
    ];
  }
  if (platform === "win32") {
    const localAppData =
      env.LOCALAPPDATA?.trim() || path.join(homeDir, "AppData", "Local");
    return [path.join(localAppData, "Miaotu", "Miaotu.exe")];
  }
  return [
    path.join(homeDir, ".local", "bin", "miaotu"),
    "/usr/local/bin/miaotu",
    "/usr/bin/miaotu",
  ];
}

function defaultLaunchUri(
  uri: string,
  appPath: string,
  platform: NodeJS.Platform,
): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    let command: string;
    let args: string[];
    if (platform === "darwin") {
      command = "open";
      args = ["-a", appPath, uri];
    } else if (platform === "win32") {
      command = appPath;
      args = [uri];
    } else {
      command = "xdg-open";
      args = [uri];
    }

    const child = spawn(command, args, {
      shell: false,
      detached: true,
      stdio: "ignore",
    });

    child.once("error", (err) => {
      rejectPromise(
        new MiaotuPluginError(
          "DESKTOP_LAUNCH_FAILED",
          `Failed to launch Miaotu desktop app: ${err.message}`,
        ),
      );
    });

    child.once("spawn", () => {
      child.unref();
      resolvePromise();
    });
  });
}

export class DesktopAppManager {
  private readonly platform: NodeJS.Platform;
  private readonly homeDir: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly existsSyncFn: (filePath: string) => boolean;
  private readonly launchUriFn: (
    uri: string,
    appPath: string,
    platform: NodeJS.Platform,
  ) => Promise<void>;

  constructor(options: DesktopAppManagerOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.homeDir = options.homeDir ?? os.homedir();
    this.env = options.env ?? process.env;
    this.existsSyncFn = options.existsSyncFn ?? fs.existsSync;
    this.launchUriFn = options.launchUriFn ?? defaultLaunchUri;
  }

  detect(): DesktopAppStatus {
    const candidates = getDesktopAppCandidates(
      this.platform,
      this.homeDir,
      this.env,
    );
    for (const candidate of candidates) {
      if (this.existsSyncFn(candidate)) {
        return {
          installed: true,
          appPath: candidate,
          platform: this.platform,
          installUrl: MIAOTU_INSTALL_URL,
          installPrompt: MIAOTU_INSTALL_PROMPT,
        };
      }
    }
    return {
      installed: false,
      appPath: null,
      platform: this.platform,
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
    };
  }

  async open(
    target: DeepLinkTarget & { isRemoteClient?: boolean },
  ): Promise<OpenDesktopResult> {
    const uri = buildMiaotuDeepLink(target);
    const status = this.detect();

    if (target.isRemoteClient) {
      return {
        installed: status.installed,
        launched: false,
        uri,
        appPath: status.appPath,
        installUrl: MIAOTU_INSTALL_URL,
        installPrompt: MIAOTU_INSTALL_PROMPT,
        message:
          "Remote browser client detected; skipped opening desktop window on host. Use Export PDF/XLSX to download directly.",
      };
    }

    if (!status.installed || !status.appPath) {
      return {
        installed: false,
        launched: false,
        uri,
        appPath: null,
        installUrl: MIAOTU_INSTALL_URL,
        installPrompt: MIAOTU_INSTALL_PROMPT,
        message: `Miaotu desktop app is not installed. Follow ${MIAOTU_INSTALL_URL} to install it.`,
      };
    }

    await this.launchUriFn(uri, status.appPath, this.platform);
    return {
      installed: true,
      launched: true,
      uri,
      appPath: status.appPath,
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
      message: `Opened ${target.path} in Miaotu desktop app.`,
    };
  }
}
