import { redirect } from "next/navigation";

/**
 * The old site editor, which wrote every change live. Content editing
 * (`/admin/inhalte`) and Settings replaced it, with changes waiting for
 * Save & publish, so an old bookmark lands there instead.
 */
export default async function WebsitePage(props: { params: Promise<{ locale: string }> }) {
 const params = await props.params;
 redirect(`/${params.locale}/admin/inhalte`);
}