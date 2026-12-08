"use client";

import { Loading } from "./status";

/** Suspense fallback for whole screens. */
export function PageLoading() {
  return (
    <div className="page">
      <Loading />
    </div>
  );
}
