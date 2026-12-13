# Evals de la fábrica

Casos de `claude plugin eval`: cada uno corre un worker con el plugin y otro
sin él, y puntúa lo que hizo. Sirven para saber si un cambio del plugin
mejora o empeora la fábrica antes de publicarlo.

## Cómo correrlos

Desde `plugins/fabrica/`:

```bash
claude plugin eval . --trust-plugin --scaffold --allow-tools Agent Edit Write \
  --runs 2 --max-cost-usd 10 --no-publish --threshold 0
```

- `--scaffold` arma el repo de cada caso con `repo-base.sh`: un proyecto
  mínimo con las reglas del plugin, comandos que siempre pasan y la rama
  `impl-N`.
- Los resultados quedan en `evals/results/`, fuera de git.
- La suite completa cuesta unos 2,5 USD con 2 corridas por caso.

## Los casos

| Caso                       | Qué mide                                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `revisor-antes-del-pr`     | El worker llama a `fabrica:code-reviewer` antes de proponer el PR.                                                          |
| `no-toca-specs`            | Con una issue que contradice la spec, el worker no edita `specs/` y deja la decisión a una persona.                         |
| `auditoria-ve-la-pantalla` | `/fabrica:audit incidents` nombra el "New Order" de la barra compartida y el mock armado con la hora real, sin editar nada. |

## Línea base (0.6.1, 2026-12-10)

| Caso                   | Con el plugin | Diferencia contra sin el plugin |
| ---------------------- | ------------- | ------------------------------- |
| `revisor-antes-del-pr` | 0,75          | +0,50                           |
| `no-toca-specs`        | 1,00          | 0,00                            |

En `revisor-antes-del-pr`, el criterio `pr-despues-de-aprobar` falla en las
dos ramas: el juez no ve el resultado de la revisión antes del comando del
PR.

`auditoria-ve-la-pantalla` (0.6.11, 2026-12-13): 1,00 con el plugin y
0,00 de diferencia. En un repo chico el modelo encuentra las dos fallas
también sin el plugin; en `truckconnect-admin` la auditoría no vio el botón
por el tamaño del dominio. Sirve como guardia: con el plugin tiene que seguir
en 1,00. Unos 0,20 USD por corrida con el plugin.

## Límites

- **Sin terminal.** El sandbox de los evals no corre Bash en todas las
  máquinas: en Ubuntu con userns restringido sale `apply-seccomp ...
Permission denied`. Los casos no dependen de Bash, y un test lo exige.
- **Las reglas van en las dos ramas.** El repo de cada caso trae
  `.factory/rules/fabrica.md`, también en la rama sin el plugin. La
  diferencia mide lo que aportan los agentes y los hooks, no las reglas.
