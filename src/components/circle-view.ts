"use client";

import { useCallback, useEffect, useState } from "react";
import type { ApiResult, Operations } from "@/contracts/santa";
import { request } from "./santa-api";

export function useCircleView<K extends "organizer" | "participant">(role: K, circleId: string) {
  const [result, setResult] = useState<ApiResult<Operations[K]["output"]> | null>(null);
  const refresh = useCallback(async () => {
    setResult(await request(role, undefined, circleId));
  }, [role, circleId]);

  useEffect(() => {
    let current = true;
    void request(role, undefined, circleId).then((next) => {
      if (current) setResult(next);
    });
    return () => { current = false; };
  }, [role, circleId]);

  return {
    view: result?.ok ? result.data : null,
    loadError: result && !result.ok ? result.error.code : null,
    refresh,
  };
}
