import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom, idParamFrom } from '../http/actor.ts';
import {
  addAlertNoteSchema,
  assignAlertSchema,
  changeAlertStatusSchema,
  countAlertTechniquesQuerySchema,
  escalateAlertSchema,
  listAlertEventsQuerySchema,
  listAlertsQuerySchema,
} from '../validators/alerts.schema.ts';
import {
  toAlertDetailDto,
  toAlertDto,
  toAlertEventPageDto,
  toAlertNoteDto,
  toAlertPageDto,
} from '../../application/dtos/alerts/response/alert-response.dto.ts';
import type {
  IAddAlertNoteUseCase,
  IAssignAlertUseCase,
  IChangeAlertStatusUseCase,
  ICountAlertTechniquesUseCase,
  IEscalateAlertUseCase,
  IGetAlertHistoryUseCase,
  IGetAlertSummaryUseCase,
  IGetAlertUseCase,
  IListAlertAssigneesUseCase,
  IListAlertEventsUseCase,
  IListAlertsUseCase,
} from '../../application/interfaces/use-cases/alerts.interface.ts';

const send = (res: Response, status: HttpStatusCode, data: unknown, message: SuccessMessage) => {
  res.status(status).json(new ApiResponse(status, data, message));
};

@injectable()
export class AlertsController {
  constructor(
    @inject(TYPES.ListAlertsUseCase) private readonly _list: IListAlertsUseCase,
    @inject(TYPES.CountAlertTechniquesUseCase)
    private readonly _techniques: ICountAlertTechniquesUseCase,
    @inject(TYPES.GetAlertSummaryUseCase) private readonly _summary: IGetAlertSummaryUseCase,
    @inject(TYPES.GetAlertUseCase) private readonly _get: IGetAlertUseCase,
    @inject(TYPES.ListAlertEventsUseCase) private readonly _events: IListAlertEventsUseCase,
    @inject(TYPES.GetAlertHistoryUseCase) private readonly _history: IGetAlertHistoryUseCase,
    @inject(TYPES.ListAlertAssigneesUseCase)
    private readonly _assignees: IListAlertAssigneesUseCase,
    @inject(TYPES.ChangeAlertStatusUseCase) private readonly _status: IChangeAlertStatusUseCase,
    @inject(TYPES.AssignAlertUseCase) private readonly _assign: IAssignAlertUseCase,
    @inject(TYPES.EscalateAlertUseCase) private readonly _escalate: IEscalateAlertUseCase,
    @inject(TYPES.AddAlertNoteUseCase) private readonly _note: IAddAlertNoteUseCase,
  ) {}

  list = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { limit, cursor, ...query } = listAlertsQuerySchema.parse(req.query);
    const page = await this._list.execute({ actor: actorFrom(req), query, limit, cursor });
    send(res, HttpStatusCode.OK, toAlertPageDto(page), SuccessMessage.ALERTS_FETCHED);
  });

  techniques = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const query = countAlertTechniquesQuerySchema.parse(req.query);
    const counts = await this._techniques.execute({ actor: actorFrom(req), query });
    send(res, HttpStatusCode.OK, counts, SuccessMessage.ALERT_TECHNIQUES_FETCHED);
  });

  summary = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const summary = await this._summary.execute({ actor: actorFrom(req) });
    send(res, HttpStatusCode.OK, summary, SuccessMessage.ALERT_SUMMARY_FETCHED);
  });

  assignees = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const users = await this._assignees.execute({ actor: actorFrom(req) });
    send(res, HttpStatusCode.OK, users, SuccessMessage.ALERT_ASSIGNEES_FETCHED);
  });

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const detail = await this._get.execute({ actor: actorFrom(req), id: idParamFrom(req, 'id') });
    send(res, HttpStatusCode.OK, toAlertDetailDto(detail), SuccessMessage.ALERT_FETCHED);
  });

  events = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { limit, cursor } = listAlertEventsQuerySchema.parse(req.query);
    const page = await this._events.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      limit,
      cursor,
    });
    send(res, HttpStatusCode.OK, toAlertEventPageDto(page), SuccessMessage.ALERT_EVENTS_FETCHED);
  });

  history = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const entries = await this._history.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
    });
    send(res, HttpStatusCode.OK, entries, SuccessMessage.ALERT_HISTORY_FETCHED);
  });

  changeStatus = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = changeAlertStatusSchema.parse(req.body);
    const alert = await this._status.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      ...body,
    });
    send(res, HttpStatusCode.OK, toAlertDto(alert), SuccessMessage.ALERT_STATUS_CHANGED);
  });

  assign = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = assignAlertSchema.parse(req.body);
    const alert = await this._assign.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      ...body,
    });
    send(res, HttpStatusCode.OK, toAlertDto(alert), SuccessMessage.ALERT_ASSIGNED);
  });

  escalate = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = escalateAlertSchema.parse(req.body);
    const alert = await this._escalate.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      ...body,
    });
    send(res, HttpStatusCode.OK, toAlertDto(alert), SuccessMessage.ALERT_ESCALATED);
  });

  addNote = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = addAlertNoteSchema.parse(req.body);
    const note = await this._note.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      ...body,
    });
    send(res, HttpStatusCode.CREATED, toAlertNoteDto(note), SuccessMessage.ALERT_NOTE_ADDED);
  });
}
