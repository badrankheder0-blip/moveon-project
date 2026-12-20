import { employmentTypeLabel } from "@mon/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { Locale } from "@/lib/i18n/config";
import { fetchJob, jobsText } from "@/lib/site/jobs";
import { JobApplicationForm } from "@/app/components/mon/blocks/JobApplicationForm";
import { PageHero } from "@/app/components/mon/blocks/PageHero";
import { siteHref } from "@/app/components/mon/links";

/** The application for one posting: its title on top, then the form. */

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: Locale; slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const job = await fetchJob(params.slug);
  return job ? { title: `${jobsText(params.locale).applyEyebrow}: ${job.title}`, robots: { index: false } } : {};
}

export default async function JobApplyPage(props: { params: Promise<{ locale: Locale; slug: string }> }) {
  const params = await props.params;
  const job = await fetchJob(params.slug);
  if (!job) notFound();

  const t = jobsText(params.locale);
  const href = (path: string) => siteHref(params.locale, path);

  const details = [
    { title: t.description, html: job.description },
    { title: t.tasks, html: job.tasks },
    { title: t.requirements, html: job.requirements },
  ].filter((part) => part.html.trim());

  return (
    <>
      <PageHero
        crumbs={[
          { label: t.home, href: href("/") },
          { label: t.jobs, href: href("/jobs") },
          { label: job.title, href: href(`/jobs/${job.slug}`) },
          { label: t.applyEyebrow.charAt(0) + t.applyEyebrow.slice(1).toLocaleLowerCase(params.locale), href: href(`/jobs/${job.slug}/bewerben`) },
        ]}
        eyebrow={[t.applyEyebrow, employmentTypeLabel(job.employmentType, params.locale), job.location].filter(Boolean).join(" · ")}
        title={job.title}
        sub={job.summary || t.applySub}
      />
      {details.length ? (
        <section className="mp-sec mp-job">
          <div className="mp-job-body">
            {details.map((part) => (
                <div className="mp-job-part" key={part.title}>
                  <h2>{part.title}</h2>
                  <div className="mp-rich" dir="auto" dangerouslySetInnerHTML={{ __html: part.html }} />
                </div>
              ))}
          </div>
        </section>
      ) : null}
      <JobApplicationForm
        slug={job.slug}
        cvRequired={job.cvRequired}
        locale={params.locale}
        text={t}
        privacyHref={href("/datenschutz")}
        jobsHref={href("/jobs")}
      />
    </>
  );
}
