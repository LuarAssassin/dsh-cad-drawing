import type { MiaotuRpcApi } from "../shared/types.ts";
import type { VectorScene } from "./vector-loader.ts";
import * as React from "react";
import { webgl2Available } from "./vector-loader.ts";

export function useVectorScene(
  api: MiaotuRpcApi | null | undefined,
  path: string | undefined,
  layout: string | undefined,
  enabled: boolean,
) {
  const [scene, setScene] = React.useState<VectorScene | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  React.useEffect(() => {
    setScene(null);
    setFailed(null);
    const open = api?.openVector;
    if (!enabled || !api || !open || !path || !webgl2Available()) return;
    let alive = true;
    let token: string | undefined;
    open({ path, layout })
      .then((result) => {
        if (!result.supported) return;
        token = result.token;
        if (!alive) {
          void api.closeVector?.({ token }).catch(() => undefined);
          return;
        }
        setScene({
          api,
          token,
          route: result.route,
          meta: result.meta,
        });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (token) void api.closeVector?.({ token }).catch(() => undefined);
    };
  }, [api, path, layout, enabled]);
  const fail = React.useCallback((reason: string) => setFailed(reason), []);
  return { scene: failed ? null : scene, fail, failed };
}
