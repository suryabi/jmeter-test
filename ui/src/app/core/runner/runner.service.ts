import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL, apiUrl } from '../http/api-base-url';
import { SKIP_LOADING } from '../http/loading.interceptor';
import {
  CreateScheduleRequest,
  DeletePlanResponse,
  FieldOptionsRequest,
  FieldOptionsResponse,
  InsightFieldConfig,
  LogPollResponse,
  ParametersSchema,
  PlanInsightsResponse,
  PlansResponse,
  RunDetail,
  RunSamplePayloadResponse,
  RunSamplesResponse,
  RunSummary,
  Schedule,
  ScheduleRecurrence,
  StartRunRequest,
  UploadPlanResponse,
} from './runner.models';

/** Background polls stay out of the shell's loading bar. */
const quiet = () => new HttpContext().set(SKIP_LOADING, true);

/**
 * Runner backend (server.js). Every URL is relative (`api/...`), so it resolves against <base href>:
 * `ng serve` proxies it to :5050, app-host serves it under /biq-data-population/.
 */
@Injectable({ providedIn: 'root' })
export class RunnerService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  private url(path: string): string {
    return apiUrl(this.base, path);
  }

  health(): Observable<{ ok: boolean; service: string }> {
    return this.http.get<{ ok: boolean; service: string }>(this.url('health'), { context: quiet() });
  }

  getPlans(): Observable<PlansResponse> {
    return this.http.get<PlansResponse>(this.url('plans'));
  }

  planDownloadUrl(file: string): string {
    return this.url(`plans/${encodeURIComponent(file)}/download`);
  }

  uploadPlan(file: File): Observable<UploadPlanResponse> {
    const filename = file.name.toLowerCase().endsWith('.jmx') ? file.name : `${file.name}.jmx`;
    return this.http.post<UploadPlanResponse>(this.url('plans'), file, {
      params: new HttpParams().set('filename', filename),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  }

  deletePlan(file: string): Observable<DeletePlanResponse> {
    return this.http.delete<DeletePlanResponse>(this.url(`plans/${encodeURIComponent(file)}`));
  }

  getPlanInsights(file: string): Observable<PlanInsightsResponse> {
    return this.http.get<PlanInsightsResponse>(this.url(`plans/${encodeURIComponent(file)}/insights`));
  }

  savePlanInsights(file: string, fields: InsightFieldConfig[]): Observable<PlanInsightsResponse> {
    return this.http.put<PlanInsightsResponse>(this.url(`plans/${encodeURIComponent(file)}/insights`), { fields });
  }

  getParameters(planFile?: string | null): Observable<ParametersSchema> {
    const params = planFile ? new HttpParams().set('plan', planFile) : new HttpParams();
    return this.http.get<ParametersSchema>(this.url('parameters'), { params });
  }

  getFieldOptions(body: FieldOptionsRequest): Observable<FieldOptionsResponse> {
    return this.http.post<FieldOptionsResponse>(this.url('field-options'), body, { context: quiet() });
  }

  listRuns(background = false): Observable<{ runs: RunSummary[] }> {
    return this.http.get<{ runs: RunSummary[] }>(this.url('runs'), background ? { context: quiet() } : {});
  }

  getRun(id: string, logTail = 100, background = false): Observable<{ run: RunDetail }> {
    return this.http.get<{ run: RunDetail }>(this.url(`runs/${id}`), {
      params: new HttpParams().set('logTail', String(logTail)),
      context: background ? quiet() : undefined,
    });
  }

  startRun(body: StartRunRequest): Observable<{ run: RunDetail }> {
    return this.http.post<{ run: RunDetail }>(this.url('runs'), body);
  }

  stopRun(id: string): Observable<{ found: boolean; stopped?: boolean }> {
    return this.http.post<{ found: boolean; stopped?: boolean }>(this.url(`runs/${id}/stop`), {});
  }

  deleteRun(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(this.url(`runs/${id}`));
  }

  pollLog(id: string, offset = 0, source: 'jmeter' | 'launcher' = 'jmeter'): Observable<LogPollResponse> {
    const params = new HttpParams().set('offset', String(offset)).set('source', source);
    return this.http.get<LogPollResponse>(this.url(`runs/${id}/log`), { params, context: quiet() });
  }

  logStreamUrl(id: string): string {
    return this.url(`runs/${id}/log/stream`);
  }

  logDownloadUrl(id: string): string {
    return this.url(`runs/${id}/log?download=1`);
  }

  htmlReportUrl(id: string): string {
    return this.url(`runs/${id}/report/`);
  }

  getRunSamples(
    id: string,
    status: 'all' | 'passed' | 'failed',
    offset = 0,
    limit = 200,
    background = false,
  ): Observable<RunSamplesResponse> {
    const params = new HttpParams().set('status', status).set('offset', String(offset)).set('limit', String(limit));
    return this.http.get<RunSamplesResponse>(this.url(`runs/${id}/samples`), {
      params,
      context: background ? quiet() : undefined,
    });
  }

  getRunSamplePayload(id: string, sampleKey: string): Observable<RunSamplePayloadResponse> {
    return this.http.get<RunSamplePayloadResponse>(this.url(`runs/${id}/samples/payload`), {
      params: new HttpParams().set('sampleKey', sampleKey),
    });
  }

  listSchedules(background = false): Observable<{ schedules: Schedule[] }> {
    return this.http.get<{ schedules: Schedule[] }>(this.url('schedules'), background ? { context: quiet() } : {});
  }

  getSchedule(id: string): Observable<{ schedule: Schedule }> {
    return this.http.get<{ schedule: Schedule }>(this.url(`schedules/${id}`));
  }

  createSchedule(body: CreateScheduleRequest): Observable<{ schedule: Schedule }> {
    return this.http.post<{ schedule: Schedule }>(this.url('schedules'), body);
  }

  updateSchedule(id: string, body: Partial<Schedule>): Observable<{ schedule: Schedule }> {
    return this.http.put<{ schedule: Schedule }>(this.url(`schedules/${id}`), body);
  }

  deleteSchedule(id: string): Observable<{ deleted: boolean; id: string }> {
    return this.http.delete<{ deleted: boolean; id: string }>(this.url(`schedules/${id}`));
  }

  runScheduleNow(id: string): Observable<{ run: RunDetail }> {
    return this.http.post<{ run: RunDetail }>(this.url(`schedules/${id}/run-now`), {});
  }

  previewRecurrence(recurrence: ScheduleRecurrence): Observable<{ nextRunAt: string | null }> {
    return this.http.post<{ nextRunAt: string | null }>(
      this.url('schedules/preview'),
      { recurrence },
      { context: quiet() },
    );
  }
}
