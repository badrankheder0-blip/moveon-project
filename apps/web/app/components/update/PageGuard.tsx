"use client";

import { unstable_rethrow, usePathname } from "next/navigation";
import { Component, type ReactNode } from "react";

import type { Locale } from "@/lib/i18n/config";
import { isStaleRelease, reloadOnce } from "@/lib/recover";

/**
 * What a visitor sees when a page fails to draw, instead of Next's white
 * "Application error". A page left over from an earlier release loads itself
 * again; anything else says so, with a way on.
 *
 * Not Next's error.tsx / global-error.tsx: those are script files of their
 * own, and waiting for them while the page started made React fail at random
 * on ordinary pages (error #418). This one ships with the layout. Its words
 * are here too, because the translations may be what failed.
 */
const TEXT: Record<Locale, { title: string; text: string; reload: string }> = {
  de: { title: "Hier ist etwas schiefgelaufen", text: "Bitte laden Sie die Seite neu. Ihre Angaben in der Buchung bleiben erhalten.", reload: "Neu laden" },
  en: { title: "Something went wrong here", text: "Please reload the page. What you entered in your booking is kept.", reload: "Reload" },
  ar: { title: "حدث خطأ ما هنا", text: "يرجى إعادة تحميل الصفحة. ما أدخلته في الحجز يبقى محفوظاً.", reload: "إعادة التحميل" },
  tr: { title: "Burada bir sorun oluştu", text: "Lütfen sayfayı yeniden yükleyin. Rezervasyonda girdiğiniz bilgiler korunur.", reload: "Yeniden yükle" },
};

interface State {
  error: unknown;
  failed: boolean;
  reloading: boolean;
  path: string;
}

class Guard extends Component<{ path: string; locale: Locale; children: ReactNode }, State> {
  override state: State = { error: null, failed: false, reloading: false, path: this.props.path };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // Next's own signals (redirect, not found) travel as errors: let them pass.
    unstable_rethrow(error);
    return { error, failed: true, reloading: isStaleRelease(error) };
  }

  /** Another page is another chance. */
  static getDerivedStateFromProps(props: { path: string }, state: State): Partial<State> | null {
    return props.path === state.path ? null : { path: props.path, error: null, failed: false, reloading: false };
  }

  override componentDidCatch(error: unknown) {
    if (isStaleRelease(error) && !reloadOnce()) this.setState({ reloading: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.state.reloading) return <div aria-busy="true" style={{ minHeight: "60vh" }} />;
    const text = TEXT[this.props.locale];
    return (
      <div role="alert" style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>{text.title}</h1>
        <p style={{ maxWidth: 460, color: "#4a514d" }}>{text.text}</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 44, padding: "0 20px", border: 0, borderRadius: 8, background: "#d71635", color: "#ffffff", fontWeight: 700, cursor: "pointer" }}>
          {text.reload}
        </button>
      </div>
    );
  }
}

export function PageGuard({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <Guard path={usePathname()} locale={locale}>
      {children}
    </Guard>
  );
}
