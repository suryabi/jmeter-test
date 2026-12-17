import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowUpDown, lucideChevronDown, lucideChevronUp, lucideEllipsis } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import {
  type ColumnDef,
  createPaginatedRowModel,
  createSortedRowModel,
  injectTable,
  type PaginationState,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  type SortingState,
  tableFeatures,
} from '@tanstack/angular-table';
import { StateBadge } from '../state-color/state-badge';
import { StateColor } from '../state-color/state-color';

/** Library-agnostic column definition. `header` is a translation key. */
export interface GridColumn<T> {
  id: string;
  header: string;
  /** Text for the cell; defaults to `row[id]`. */
  cell?: (row: T) => string;
  /** When set, the cell is drawn as a state badge in this colour. */
  stateColor?: (row: T) => StateColor;
  sortable?: boolean;
  /** Value used for sorting when it differs from the displayed text (e.g. an ISO date). */
  sortValue?: (row: T) => string;
  /** CSS width, e.g. '8rem' or '20%'. */
  width?: string;
}

/** Entries of the row actions menu. `label` is a translation key; `action` is emitted in `rowAction`. */
export interface GridRowAction {
  action: string;
  label: string;
  destructive?: boolean;
}

export type SortDir = 'asc' | 'desc' | null;

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric },
});

/**
 * Thin data-grid wrapper (TanStack Table + Spartan Hlm table). Feature code uses only these inputs/outputs,
 * so the engine can be swapped for @suryabi/spartan-grid later without touching features.
 */
@Component({
  selector: 'app-data-grid',
  imports: [
    HlmTableImports,
    HlmButtonImports,
    HlmSkeletonImports,
    HlmDropdownMenuImports,
    NgIcon,
    TranslatePipe,
    StateBadge,
  ],
  providers: [provideIcons({ lucideArrowUpDown, lucideChevronUp, lucideChevronDown, lucideEllipsis })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div hlmTableContainer class="rounded-lg border">
      <table hlmTable>
        <thead hlmTHead>
          <tr hlmTr>
            @for (col of columns(); track col.id) {
              <th hlmTh [style.width]="col.width ?? null">
                @if (col.sortable) {
                  <button type="button" class="inline-flex items-center gap-1" (click)="toggleSort(col.id)">
                    {{ col.header | translate }}
                    <ng-icon [name]="sortIcon(col.id)" class="opacity-60" />
                  </button>
                } @else {
                  {{ col.header | translate }}
                }
              </th>
            }
            @if (actions().length) {
              <th hlmTh class="w-12"><span class="sr-only">{{ 'grid.actions' | translate }}</span></th>
            }
          </tr>
        </thead>
        <tbody hlmTBody>
          @if (loading()) {
            @for (i of skeletonRows; track i) {
              <tr hlmTr>
                @for (col of columns(); track col.id) {
                  <td hlmTd><hlm-skeleton class="h-4 w-3/4" /></td>
                }
                @if (actions().length) {
                  <td hlmTd></td>
                }
              </tr>
            }
          } @else {
            @for (row of table.getRowModel().rows; track row.id) {
              <tr hlmTr>
                @for (col of columns(); track col.id) {
                  <td hlmTd>
                    @if (col.stateColor) {
                      <app-state-badge [color]="col.stateColor(row.original)" [dot]="true">
                        {{ text(col, row.original) }}
                      </app-state-badge>
                    } @else {
                      {{ text(col, row.original) }}
                    }
                  </td>
                }
                @if (actions().length) {
                  <td hlmTd class="text-end">
                    <button
                      hlmBtn
                      variant="ghost"
                      size="icon-sm"
                      [hlmDropdownMenuTrigger]="menu"
                      [attr.aria-label]="'grid.actions' | translate"
                    >
                      <ng-icon name="lucideEllipsis" />
                    </button>
                    <ng-template #menu>
                      <div hlmDropdownMenu>
                        @for (a of actions(); track a.action) {
                          <button
                            hlmDropdownMenuItem
                            [variant]="a.destructive ? 'destructive' : 'default'"
                            (triggered)="rowAction.emit({ action: a.action, row: row.original })"
                          >
                            {{ a.label | translate }}
                          </button>
                        }
                      </div>
                    </ng-template>
                  </td>
                }
              </tr>
            } @empty {
              <tr hlmTr>
                <td hlmTd [attr.colspan]="colspan()" class="text-muted-foreground py-8 text-center">
                  {{ emptyText() | translate }}
                </td>
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
    @if (!loading() && table.getPageCount() > 1) {
      <div class="text-muted-foreground mt-3 flex items-center justify-between text-sm">
        <span>{{ 'grid.range' | translate: range() }}</span>
        <div class="flex gap-2">
          <button
            hlmBtn
            variant="outline"
            size="sm"
            [disabled]="!table.getCanPreviousPage()"
            (click)="table.previousPage()"
            [attr.aria-label]="'grid.previous' | translate"
          >
            ‹
          </button>
          <button
            hlmBtn
            variant="outline"
            size="sm"
            [disabled]="!table.getCanNextPage()"
            (click)="table.nextPage()"
            [attr.aria-label]="'grid.next' | translate"
          >
            ›
          </button>
        </div>
      </div>
    }
  `,
})
export class DataGrid<T extends object> {
  readonly columns = input.required<GridColumn<T>[]>();
  readonly rows = input.required<T[]>();
  readonly loading = input(false);
  readonly pageSize = input(20);
  readonly actions = input<GridRowAction[]>([]);
  readonly emptyText = input('grid.empty');
  readonly rowAction = output<{ action: string; row: T }>();
  readonly sortChange = output<{ id: string; dir: SortDir }>();

  protected readonly skeletonRows = [0, 1, 2, 3, 4];
  private readonly sorting = signal<SortingState>([]);
  private readonly pagination = signal<PaginationState>({ pageIndex: 0, pageSize: 20 });

  private readonly columnDefs = computed<ColumnDef<typeof features, T, unknown>[]>(() =>
    this.columns().map((col) => ({
      id: col.id,
      accessorFn: (row: T) => (col.sortValue ? col.sortValue(row) : this.text(col, row)),
      enableSorting: col.sortable ?? false,
      sortFn: 'alphanumeric',
    })),
  );

  protected readonly table = injectTable(() => ({
    features,
    data: this.rows(),
    columns: this.columnDefs(),
    state: {
      sorting: this.sorting(),
      pagination: { ...this.pagination(), pageSize: this.pageSize() },
    },
    onSortingChange: (u) => (typeof u === 'function' ? this.sorting.update(u) : this.sorting.set(u)),
    onPaginationChange: (u) => (typeof u === 'function' ? this.pagination.update(u) : this.pagination.set(u)),
  }));

  protected readonly colspan = computed(() => this.columns().length + (this.actions().length ? 1 : 0));

  protected readonly range = computed(() => {
    const { pageIndex } = this.pagination();
    const size = this.pageSize();
    const total = this.rows().length;
    return { from: total ? pageIndex * size + 1 : 0, to: Math.min(total, (pageIndex + 1) * size), total };
  });

  constructor() {
    // Back to the first page when the data set changes (e.g. a new search).
    effect(() => {
      this.rows();
      this.pagination.update((p) => ({ ...p, pageIndex: 0 }));
    });
  }

  protected text(col: GridColumn<T>, row: T): string {
    if (col.cell) return col.cell(row);
    const value = (row as unknown as Record<string, unknown>)[col.id];
    return value == null ? '' : String(value);
  }

  protected sortIcon(id: string): string {
    const current = this.sorting().find((s) => s.id === id);
    if (!current) return 'lucideArrowUpDown';
    return current.desc ? 'lucideChevronDown' : 'lucideChevronUp';
  }

  protected toggleSort(id: string): void {
    const current = this.sorting().find((s) => s.id === id);
    const dir: SortDir = !current ? 'asc' : current.desc ? null : 'desc';
    this.sorting.set(dir ? [{ id, desc: dir === 'desc' }] : []);
    this.sortChange.emit({ id, dir });
  }
}
