/* S5 — Check your profile (R-04, Journey 1 step 9)

   The form reads the draft answers from the query string, so it is a client
   component behind a Suspense boundary. */

import { Suspense } from "react";
import { ReviewForm } from "./ReviewForm";

export default function ReviewPage() {
  return (
    <Suspense
      fallback={
        <div className="app">
          <main className="main">
            <div className="wrap narrow">
              <div className="skeleton" style={{ height: 180 }} />
            </div>
          </main>
        </div>
      }
    >
      <ReviewForm />
    </Suspense>
  );
}
