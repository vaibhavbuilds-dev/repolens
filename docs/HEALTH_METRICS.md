# Health metrics — methods
- Cyclomatic complexity: documented approximation 1 + branch keywords/operators per file (not a CFG).
- Nesting: brace-depth approximation. Coupling: fan-in/fan-out from the dependency graph.
- Cycles: DFS over import edges. Orphans: code files with no edges — candidate dead code only
  (dynamic imports/framework routes/plugins can be false positives).
- Security rules are pattern-based with CWE references; secrets are masked in findings and never
  persisted raw. A pattern match is a review concern, not proof of exploitability.
- Scores: 100 - severity penalties (critical 25/high 12/medium 5/low 2/info 0.5) per dimension,
  averaged over measured dimensions only. Heuristic, not a calibrated probability.
