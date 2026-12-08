"use client";

import Link from "next/link";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";

export default function LocaleNotFound() {
  const { locale, t } = useI18n();
  return (
    <div className="page">
      <h1 className="page-title mt-6">{t.notFound.title}</h1>
      <p className="lead mt-3">{t.notFound.text}</p>
      <Link href={paths.home(locale)} className="btn btn-primary mt-6">
        {t.notFound.home}
      </Link>
    </div>
  );
}
