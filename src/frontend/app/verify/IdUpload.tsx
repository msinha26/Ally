"use client";

/* The ID upload (item 27).

   The limits are STATED above the control, checked here for immediacy, and
   checked again in the server action — which is the one that counts, because
   `accept` and this handler are both the browser's and the browser is not
   trusted (rules.idUploadRejection).

   The file is not retained in this build: see store.submitVerification. The
   note below the control says so, because the paragraph above it promises
   encrypted storage in India and this build cannot do that. */

import { useState } from "react";
import { uploadIdAction } from "@/lib/actions";
import { ID_UPLOAD_FORMATS, ID_UPLOAD_MAX_BYTES, idUploadRejection } from "@/lib/rules";

export function IdUpload() {
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  return (
    <form action={uploadIdAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
        Upload a photo of your ID
      </strong>
      <span className="muted" style={{ fontSize: 13 }}>
        JPEG, PNG or HEIC, up to 5 MB.
      </span>

      <label className="field">
        <span className="sr-only">Choose a photo of your ID</span>
        <input
          type="file"
          name="idFile"
          accept={ID_UPLOAD_FORMATS.join(",")}
          required
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) { setProblem(null); setChosen(null); return; }
            setChosen(f.name);
            setProblem(idUploadRejection({ type: f.type, size: f.size }));
          }}
          style={{ font: "inherit", fontSize: 14, minHeight: 44, width: "100%" }}
        />
      </label>

      {/* The check is a check of the NAME and the DATE OF BIRTH on the
          document. In this build they are typed from the photo; in the
          shipped product the document reader reads them. Either way, on a
          pass the profile takes the ID's name and age group BY DEFAULT. */}
      <label className="field">
        Name exactly as printed on your ID
        <input
          type="text"
          name="nameOnId"
          className="input"
          placeholder="As printed, spelling included"
          required
          maxLength={60}
          autoComplete="name"
        />
      </label>

      <label className="field">
        Date of birth as printed on your ID
        <input
          type="date"
          name="dobOnId"
          className="input"
          required
          max={new Date().toISOString().slice(0, 10)}
        />
      </label>

      <span className="muted" style={{ fontSize: 12 }}>
        The verification check reads the name and date of birth on your ID. If the check passes,
        your profile takes the name and the age group from your ID — the document is the source
        of truth. Your date of birth itself is never shown to anyone.
      </span>

      {chosen && !problem && (
        <span className="muted" style={{ fontSize: 12 }}>
          {chosen} · under the {Math.round(ID_UPLOAD_MAX_BYTES / (1024 * 1024))} MB limit.
        </span>
      )}

      {problem && (
        <span role="alert" className="notice notice-warn" style={{ fontSize: 13 }}>
          {problem}
        </span>
      )}

      <button type="submit" className="btn" disabled={problem !== null} style={{ width: "100%" }}>
        Upload my ID
      </button>

      <span className="muted" style={{ fontSize: 12, textAlign: "center" }}>
        In this build the file is checked and then discarded: only its type and size are recorded.
      </span>
    </form>
  );
}
