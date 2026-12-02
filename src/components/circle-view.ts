"use client";

import { useCallback, useEffect, useState } from "react";
import type { ApiResult, Operations } from "@/contracts/santa";
import { request } from "./santa-api";

export function useCircleView<K extends "organizer" | "participant" | "listCircles" | "listParticipantCircles">(operation: K, circleId = "") {
  const [result, setResult] = useState<ApiResult<Operations[K]["output"]> | null>(null);
  const refresh = useCallback(async () => {
    setResult(await request(operation, undefined, circleId));
  }, [operation, circleId]);

  useEffect(() => {
    let current = true;
    void request(operation, undefined, circleId).then((next) => {
      if (current) setResult(next);
    });
    return () => { current = false; };
  }, [operation, circleId]);

  return {
    view: result?.ok ? result.data : null,
    loadError: result && !result.ok ? result.error.code : null,
    refresh,
  };
}
