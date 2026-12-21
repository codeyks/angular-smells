# Code-smell detection accuracy fixtures

This dataset contains positive cases for the 11 detectors registered in
`lib/analyzer.ts`. Some cases use multiple files to model project-level relationships:
coupled services, prop drilling, and duplicated components. The direct-DOM detector
has four distinct access patterns. Repeated identifier-only variations were removed.
The directory name identifies the intended smell.

Run the accuracy check from PowerShell at the repository root:

```powershell
npx tsx ".\test-suite\accuracy.ts"
```

The report counts test cases, not support files. Multi-file cases list the files
expected to contain detections in `accuracy.ts`; a case passes only when all of those
files are detected. Multiple locations still count as one detected case.

Some smell definitions overlap (for example, a component with many `@Input`s also
meets the prop-drilling detector's input-count rule). Some cases also contain
multiple occurrences of the intended smell. All current fixtures are positive cases, so this reports detection on the supplied
cases, not false-positive performance on clean code.
