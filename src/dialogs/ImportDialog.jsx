import { useRef, useState } from "react";
import { FileUp, CircleCheck, TriangleAlert, Search } from "lucide-react";
import { useApp } from "../state/AppContext.jsx";
import { Dialog, Button } from "../components/ui.jsx";
import { parseLetterboxdCSV, planImport } from "../lib/csv/letterboxd.js";

const MAX_BYTES = 20 * 1024 * 1024;

export function ImportDialog() {
  const { t, movies, importEntries, applyRatingUpdates, closeDialog, openDialog, notify, tmdb, rankingStatus } = useApp();
  const [step, setStep] = useState("pick"); // pick | review | done
  const [error, setError] = useState(null);
  const [parsed, setParsed] = useState(null); // { fileName, entries, failed }
  const [mode, setMode] = useState("add");
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [summary, setSummary] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  const readFile = async (file) => {
    setError(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError(t("import.error.tooLarge"));
    if (!/\.(csv|txt)$/i.test(file.name) && file.type && !/csv|text\/plain|excel/.test(file.type)) {
      return setError(t("import.error.notCsv"));
    }
    let text;
    try {
      text = await file.text();
    } catch {
      return setError(t("import.error.read"));
    }
    const r = parseLetterboxdCSV(text);
    if (!r.ok) return setError(t(`import.error.${r.error}`, { line: r.line }));
    setParsed({ fileName: file.name, entries: r.entries, failed: r.failed, hasRatings: r.hasRatings });
    setStep("review");
  };

  const plan = parsed ? planImport(parsed.entries, movies, { replace: mode === "replace", overwriteManual }) : null;
  const invalidYears = parsed ? parsed.entries.filter((e) => e.invalidYear).length : 0;
  const invalidRatings = parsed ? parsed.entries.filter((e) => e.invalidRating).length : 0;
  const changes = plan ? plan.fresh.length + plan.ratingUpdates.length : 0;

  const doImport = () => {
    const created = importEntries(
      plan.fresh.map(({ title, year, letterboxdUri, rating }) => ({ title, year, letterboxdUri, rating, ratingSource: rating ? "letterboxd" : null })),
      mode,
    );
    if (mode === "add") applyRatingUpdates(plan.ratingUpdates);
    const s = {
      imported: created.length,
      skipped: plan.duplicates.length,
      failed: parsed.failed.length,
      ratings: mode === "add" ? plan.ratingUpdates.length : 0,
      kept: mode === "add" ? plan.ratingConflicts.length : 0,
    };
    setSummary(s);
    setStep("done");
    notify(t("import.doneToast", { n: s.imported }), "success");
  };

  const footer =
    step === "review" ? (
      <>
        <Button onClick={() => setStep("pick")}>{t("common.back")}</Button>
        <Button
          variant={mode === "replace" ? "danger" : "primary"}
          onClick={doImport}
          disabled={(mode === "replace" && !replaceConfirmed) || changes === 0}
          data-testid="do-import"
        >
          {mode === "replace"
            ? t("import.replaceButton", { n: plan.fresh.length })
            : plan.fresh.length === 0
              ? t("import.updateRatingsButton", { n: plan.ratingUpdates.length })
              : t("import.addButton", { n: plan.fresh.length })}
        </Button>
      </>
    ) : step === "done" ? (
      <>
        {tmdb && summary?.imported ? (
          <Button icon={Search} onClick={() => openDialog("find-posters")}>
            {t("posters.find")}
          </Button>
        ) : null}
        <Button variant="primary" onClick={closeDialog}>
          {t("common.done")}
        </Button>
      </>
    ) : null;

  return (
    <Dialog title={t("import.title")} onClose={closeDialog} footer={footer}>
      {step === "pick" ? (
        <div className="import">
          <div
            className={`dropzone ${dragOver ? "is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              readFile(e.dataTransfer.files?.[0]);
            }}
          >
            <FileUp size={28} strokeWidth={1.5} aria-hidden="true" />
            <p>{t("import.drop")}</p>
            <Button variant="primary" onClick={() => fileRef.current?.click()}>
              {t("import.choose")}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              hidden
              data-testid="csv-input"
              onChange={(e) => {
                readFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {error ? (
            <div className="notice notice--error" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
          <details className="howto">
            <summary>{t("import.howTo")}</summary>
            <ol>
              <li>{t("import.step1")}</li>
              <li>{t("import.step2")}</li>
              <li>{t("import.step3")}</li>
              <li>{t("import.step4")}</li>
              <li>{t("import.step5")}</li>
            </ol>
            <p className="muted small">{t("import.privacy")}</p>
          </details>
        </div>
      ) : null}

      {step === "review" ? (
        <div className="import">
          <p className="muted small">{parsed.fileName}</p>
          <dl className="import-summary">
            <div>
              <dt>{t("import.new")}</dt>
              <dd data-testid="count-new">{plan.fresh.length}</dd>
            </div>
            <div>
              <dt>{t("import.duplicates")}</dt>
              <dd data-testid="count-dup">{plan.duplicates.length}</dd>
            </div>
            <div>
              <dt>{t("import.failed")}</dt>
              <dd data-testid="count-failed">{parsed.failed.length}</dd>
            </div>
          </dl>
          {parsed.hasRatings && mode === "add" ? (
            <div className="notice notice--subtle" data-testid="ratings-summary">
              <span>
                {t("import.ratingsFound", { n: parsed.entries.filter((e) => e.rating).length })} {t("import.ratingsUpdate", { n: plan.ratingUpdates.length })}
              </span>
            </div>
          ) : null}
          {plan.ratingConflicts.length || (overwriteManual && mode === "add") ? (
            <label className="checkbox notice notice--warning">
              <input type="checkbox" checked={overwriteManual} onChange={(e) => setOverwriteManual(e.target.checked)} data-testid="overwrite-manual" />
              <span>{t("import.overwriteManual", { n: plan.ratingConflicts.length || planImport(parsed.entries, movies, {}).ratingConflicts.length })}</span>
            </label>
          ) : null}
          {invalidRatings ? <p className="muted small">{t("import.invalidRatings", { n: invalidRatings })}</p> : null}
          {parsed.failed.length ? (
            <details className="howto">
              <summary>{t("import.failedDetails")}</summary>
              <ul className="small">
                {parsed.failed.slice(0, 20).map((f) => (
                  <li key={f.line}>{t("import.failedRow", { line: f.line, reason: t(`import.reason.${f.reason}`) })}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {invalidYears ? <p className="muted small">{t("import.invalidYears", { n: invalidYears })}</p> : null}
          {plan.duplicates.length ? (
            <details className="howto">
              <summary>{t("import.duplicateDetails")}</summary>
              <ul className="small">
                {plan.duplicates.slice(0, 30).map((d) => (
                  <li key={d.line}>
                    {d.title} {d.year ? `(${d.year})` : ""}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {movies.length ? (
            <fieldset className="radio-cards">
              <legend className="field__label">{t("import.mode")}</legend>
              <label className={`radio-card ${mode === "add" ? "is-active" : ""}`}>
                <input type="radio" name="mode" value="add" checked={mode === "add"} onChange={() => setMode("add")} />
                <span>
                  <strong>{t("import.modeAdd")}</strong>
                  <small>{t("import.modeAddHint")}</small>
                </span>
              </label>
              <label className={`radio-card ${mode === "replace" ? "is-active" : ""}`}>
                <input type="radio" name="mode" value="replace" checked={mode === "replace"} onChange={() => setMode("replace")} />
                <span>
                  <strong>{t("import.modeReplace")}</strong>
                  <small>{t("import.modeReplaceHint")}</small>
                </span>
              </label>
            </fieldset>
          ) : null}
          {mode === "replace" ? (
            <label className="checkbox notice notice--warning">
              <input type="checkbox" checked={replaceConfirmed} onChange={(e) => setReplaceConfirmed(e.target.checked)} />
              <span>
                {t("import.replaceConfirm", { n: movies.length })}
                {rankingStatus !== "none" ? ` ${t("import.replaceRanking")}` : ""}
              </span>
            </label>
          ) : null}
          {mode === "add" && rankingStatus !== "none" && plan.fresh.length ? <p className="muted small">{t("import.rankingNote")}</p> : null}
        </div>
      ) : null}

      {step === "done" && summary ? (
        <div className="import import--done">
          <CircleCheck size={32} strokeWidth={1.5} className="accent" aria-hidden="true" />
          <p className="import-done__lead">{t("import.doneLead", { n: summary.imported })}</p>
          <p className="muted">{t("import.doneDetail", { skipped: summary.skipped, failed: summary.failed })}</p>
          {summary.ratings || summary.kept ? <p className="muted" data-testid="ratings-done">{t("import.ratingsDone", { n: summary.ratings, kept: summary.kept })}</p> : null}
          {!tmdb ? <p className="muted small">{t("import.noKeyPosters")}</p> : null}
        </div>
      ) : null}
    </Dialog>
  );
}
