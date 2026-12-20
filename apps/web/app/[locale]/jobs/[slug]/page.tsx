import { benefitLabel, employmentTypeLabel, jobExperienceText, jobFacts, jobLanguageName, languageLevelLabel, licenceLabel } from "@mon/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import type { Locale } from "@/lib/i18n/config";
import { fetchJob, jobsText } from "@/lib/site/jobs";
import { alternatesFor } from "@/lib/site/seo";
import { loadPage } from "@/app/components/mon/blocks/content";
import { PageHero } from "@/app/components/mon/blocks/PageHero";
import { siteHref } from "@/app/components/mon/links";
import { Arrow } from "@/app/components/mon/Icons";

/**
 * One job posting: its title, place and hours, then the sections the office
 * wrote for it in the dashboard (about the role, tasks, profile, what we
 * offer — an empty one is left out) with the facts and "Apply now" beside
 * them. The hero photo is the Jobs page's.
 */

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: Locale; slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const job = await fetchJob(params.slug);
  return job ? { title: job.title, description: job.summary || null, alternates: alternatesFor(params.locale, `/jobs/${params.slug}`) } : {};
}

export default async function JobPage(props: { params: Promise<{ locale: Locale; slug: string }> }) {
  const params = await props.params;
  const [job, page] = await Promise.all([fetchJob(params.slug), loadPage(params.locale, "page-jobs")]);
  if (!job) notFound();

  const t = jobsText(params.locale);
  const href = (path: string) => siteHref(params.locale, path);
  const applyHref = href(`/jobs/${job.slug}/bewerben`);
  const type = employmentTypeLabel(job.employmentType, params.locale);
  const facts = jobFacts(job, params.locale);
  const experience = jobExperienceText(job.experienceYears, params.locale);
  const needs = [
    ...(experience ? [experience] : []),
    ...job.licences.map((licence) => licenceLabel(licence, params.locale)),
    ...job.languages.map((language) => `${jobLanguageName(language.code, params.locale)} · ${languageLevelLabel(language.level, params.locale)}`),
  ];
  const benefits = job.benefits.map((benefit) => benefitLabel(benefit, params.locale));
  const contact = job.contactName || job.contactPhone || job.contactEmail;

  const sections = [
    { title: t.description, html: job.description, chips: [] as string[], red: false },
    { title: t.tasks, html: job.tasks, chips: [] as string[], red: false },
    { title: t.requirements, html: job.requirements, chips: needs, red: false },
    { title: t.offer, html: job.offer, chips: benefits, red: true },
  ].filter((section) => section.html.trim() || section.chips.length);

  return (
    <>
      <PageHero
        crumbs={[
          { label: t.home, href: href("/") },
          { label: t.jobs, href: href("/jobs") },
          { label: job.title, href: href(`/jobs/${job.slug}`) },
        ]}
        eyebrow={[type, job.location].filter(Boolean).join(" · ").toLocaleUpperCase(params.locale)}
        title={job.title}
        sub={job.summary}
        img={page.img("hero.img")}
        btn={{ label: t.applyNow, href: applyHref }}
        btn2={{ label: t.allJobs, href: href("/jobs#roles") }}
      />

      <section style={{ position: "relative" }}>
        <div className="mp-sec mp-job">
          <div className="mp-job-body">
            {sections.map((section) => (
              <div key={section.title} className="mp-job-part" data-rv="1">
                <h2>{section.title}</h2>
                {section.html.trim() ? <div className="mp-rich" dir="auto" dangerouslySetInnerHTML={{ __html: section.html }} /> : null}
                {section.chips.length ? (
                  <ul className={section.red ? "mp-job-chips is-red" : "mp-job-chips"}>
                    {section.chips.map((chip) => (
                      <li key={chip}>{chip}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>

          <aside className="mp-job-aside" data-rv="2">
            <dl>
              {facts.map((fact) => (
                <div key={fact.key}>
                  <dt>{fact.label}</dt>
                  <dd dir="auto">{fact.value}</dd>
                </div>
              ))}
            </dl>
            <b>{t.asideTitle}</b>
            <p>{t.asideText}</p>
            <Link href={applyHref} className="mp-btn">
              {t.applyNow}
              <Arrow size={15} />
            </Link>
            {contact ? (
              <div className="mp-job-contact">
                <small>{t.contactTitle}</small>
                {job.contactName ? <strong dir="auto">{job.contactName}</strong> : null}
                {job.contactPhone ? (
                  <a href={`tel:${job.contactPhone.replace(/[^\d+]/g, "")}`} dir="ltr">
                    {job.contactPhone}
                  </a>
                ) : null}
                {job.contactEmail ? (
                  <a href={`mailto:${job.contactEmail}`} dir="ltr">
                    {job.contactEmail}
                  </a>
                ) : null}
              </div>
            ) : null}
          </aside>
        </div>
      </section>
    </>
  );
}
