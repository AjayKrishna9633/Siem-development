import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { toDetectionRuleDto } from '../../application/dtos/detection-rules/response/detection-rule-response.dto.ts';
import { toRulePreviewDto } from '../../application/dtos/detection-rules/response/rule-preview-response.dto.ts';
import type {
  IArchiveDetectionRuleUseCase,
  ICreateDetectionRuleUseCase,
  IGetDetectionRuleUseCase,
  IGetRuleCoverageUseCase,
  IListDetectionRulesUseCase,
  IPreviewDetectionRuleUseCase,
  ISetDetectionRuleEnabledUseCase,
  IUpdateDetectionRuleUseCase,
} from '../../application/interfaces/use-cases/detection-rules.interface.ts';
import { actorFrom, idParamFrom } from '../http/actor.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import {
  createRuleSchema,
  listRulesQuerySchema,
  previewRuleSchema,
  ruleVersionSchema,
  updateRuleSchema,
} from '../validators/detection-rules.schema.ts';

const send = (res: Response, status: HttpStatusCode, data: unknown, message: SuccessMessage) => {
  res.status(status).json(new ApiResponse(status, data, message));
};

@injectable()
export class DetectionRulesController {
  constructor(
    @inject(TYPES.ListDetectionRulesUseCase) private readonly _list: IListDetectionRulesUseCase,
    @inject(TYPES.GetRuleCoverageUseCase) private readonly _coverage: IGetRuleCoverageUseCase,
    @inject(TYPES.GetDetectionRuleUseCase) private readonly _get: IGetDetectionRuleUseCase,
    @inject(TYPES.CreateDetectionRuleUseCase) private readonly _create: ICreateDetectionRuleUseCase,
    @inject(TYPES.PreviewDetectionRuleUseCase)
    private readonly _preview: IPreviewDetectionRuleUseCase,
    @inject(TYPES.UpdateDetectionRuleUseCase) private readonly _update: IUpdateDetectionRuleUseCase,
    @inject(TYPES.SetDetectionRuleEnabledUseCase)
    private readonly _setEnabled: ISetDetectionRuleEnabledUseCase,
    @inject(TYPES.ArchiveDetectionRuleUseCase)
    private readonly _archive: IArchiveDetectionRuleUseCase,
  ) {}

  list = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { archived } = listRulesQuerySchema.parse(req.query);
    const rules = await this._list.execute({ actor: actorFrom(req), archived });
    send(res, HttpStatusCode.OK, rules.map(toDetectionRuleDto), SuccessMessage.RULES_FETCHED);
  });

  coverage = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const coverage = await this._coverage.execute({ actor: actorFrom(req) });
    send(res, HttpStatusCode.OK, coverage, SuccessMessage.RULE_COVERAGE_FETCHED);
  });

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const rule = await this._get.execute({ actor: actorFrom(req), id: idParamFrom(req, 'id') });
    send(res, HttpStatusCode.OK, toDetectionRuleDto(rule), SuccessMessage.RULE_FETCHED);
  });

  create = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = createRuleSchema.parse(req.body);
    const rule = await this._create.execute({ actor: actorFrom(req), ...body });
    send(res, HttpStatusCode.CREATED, toDetectionRuleDto(rule), SuccessMessage.RULE_CREATED);
  });

  preview = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = previewRuleSchema.parse(req.body);
    const preview = await this._preview.execute({ actor: actorFrom(req), ...body });
    send(res, HttpStatusCode.OK, toRulePreviewDto(preview), SuccessMessage.RULE_PREVIEWED);
  });

  update = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const body = updateRuleSchema.parse(req.body);
    const rule = await this._update.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      ...body,
    });
    send(res, HttpStatusCode.OK, toDetectionRuleDto(rule), SuccessMessage.RULE_SAVED);
  });

  enable = catchAsync((req: Request, res: Response) => this.setEnabled(req, res, true));

  disable = catchAsync((req: Request, res: Response) => this.setEnabled(req, res, false));

  archive = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { version } = ruleVersionSchema.parse(req.body);
    const rule = await this._archive.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      version,
    });
    send(res, HttpStatusCode.OK, toDetectionRuleDto(rule), SuccessMessage.RULE_ARCHIVED);
  });

  private async setEnabled(req: Request, res: Response, enabled: boolean): Promise<void> {
    const { version } = ruleVersionSchema.parse(req.body);
    const rule = await this._setEnabled.execute({
      actor: actorFrom(req),
      id: idParamFrom(req, 'id'),
      version,
      enabled,
    });
    send(
      res,
      HttpStatusCode.OK,
      toDetectionRuleDto(rule),
      enabled ? SuccessMessage.RULE_ENABLED : SuccessMessage.RULE_DISABLED,
    );
  }
}
