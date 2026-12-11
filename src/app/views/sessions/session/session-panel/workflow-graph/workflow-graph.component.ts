import {
  Component,
  ElementRef,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
  ViewEncapsulation,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { Store } from "@ngrx/store";
import { Category, Dataset, Job, Label, Module, Tool } from "chipster-js-common";
import * as d3 from "d3";
import d3ContextMenu from "d3-context-menu";
import { max as _max, clone, cloneDeep } from "lodash-es";
import { Observable, Subscription } from "rxjs";
import { mergeMap } from "rxjs/operators";
import { ErrorService } from "../../../../../core/errorhandler/error.service";
import { RestErrorService } from "../../../../../core/errorhandler/rest-error.service";
import { SessionData } from "../../../../../model/session/session-data";
import { DropdownCloseService } from "../../../../../shared/services/dropdown-close.service";
import { HotkeyService } from "../../../../../shared/services/hotkey.service";
import { NativeElementService } from "../../../../../shared/services/native-element.service";
import { PipeService } from "../../../../../shared/services/pipeservice.service";
import { PreferencesService } from "../../../../../shared/services/preferences.service";
import { SettingsService } from "../../../../../shared/services/settings.service";
import { ToolsService } from "../../../../../shared/services/tools.service";
import { escapeHtml } from "../../../../../shared/utilities/html";
import UtilsService from "../../../../../shared/utilities/utils";
import { DatasetContextMenuService } from "../../dataset.cotext.menu.service";
import { DatasetService } from "../../dataset.service";
import { OVERFLOW_LABEL_COLOR, resolveLabelColor, textColorForBackground } from "../../labels/label-palette";
import { LabelsContextMenuService } from "../../labels/labels-context-menu.service";
import { getSortedLabels } from "../../labels/labels-util";
import { DialogModalService } from "../../dialogmodal/dialogmodal.service";
import { GetSessionDataService } from "../../get-session-data.service";
import { SelectionHandlerService } from "../../selection-handler.service";
import { SelectionService } from "../../selection.service";
import { DatasetModalService } from "../../selectiondetails/datasetmodal.service";
import { SessionDataService } from "../../session-data.service";
import { SessionEventService } from "../../session-event.service";
import { VisualizationEventService } from "../../visualization/visualization-event.service";
import { DatasetNodeToolTip } from "./data-node-tooltip";
import { DatasetNode } from "./dataset-node";
import { Link } from "./link";
import Node from "./node";
import { WorkflowGraphService } from "./workflow-graph.service";

@Component({
  selector: "ch-workflow-graph",
  templateUrl: "./workflow-graph.component.html",
  styleUrls: ["./workflow-graph.component.less"],
  encapsulation: ViewEncapsulation.None,
})
export class WorkflowGraphComponent implements OnInit, OnChanges, OnDestroy {
  private sessionDataService = inject(SessionDataService);
  private sessionEventService = inject(SessionEventService);
  private selectionService = inject(SelectionService);
  private pipeService = inject(PipeService);
  private workflowGraphService = inject(WorkflowGraphService);
  private selectionHandlerService = inject(SelectionHandlerService);
  private store = inject<Store<any>>(Store);
  private datasetModalService = inject(DatasetModalService);
  private dialogModalService = inject(DialogModalService);
  private nativeElementService = inject(NativeElementService);
  private restErrorService = inject(RestErrorService);
  private errorService = inject(ErrorService);
  private settingService = inject(SettingsService);
  private datasetService = inject(DatasetService);
  private visualizationEventService = inject(VisualizationEventService);
  private getSessionDataService = inject(GetSessionDataService);
  private toolsService = inject(ToolsService);
  private datasetContextMenuService = inject(DatasetContextMenuService);
  private labelsContextMenuService = inject(LabelsContextMenuService);
  private hotkeyService = inject(HotkeyService);
  private preferencesService = inject(PreferencesService);
  private dropdownCloseService = inject(DropdownCloseService);
  private elementRef = inject<ElementRef<HTMLElement>>(ElementRef);

  svg: d3.Selection<SVGSVGElement, {}, HTMLElement, {}>;
  readonly modulesMap = input<Map<string, Module>>(undefined);
  readonly datasetSearch = input<string>(undefined);
  readonly defaultScale = input<number>(undefined);
  readonly enabled = input<boolean>(undefined);
  readonly sessionData = input.required<SessionData>();
  readonly tools = input<Tool[]>(undefined);

  private zoomScale: number;
  private zoomMin = 0.2;
  private zoomMax = 2;
  private zoomStepFactor = 0.2;

  private zoom;
  private isContextMenuOpen = false;
  private showDatasetSelectionTooltip = false;
  private lastContextMenuEvent: any; // Store the event for context menu handling
  private pendingContextMenuSelection: Dataset[] = null; // Pending selection for context menu

  /*
   * The color of the selected files, defined in styles.scss. It works only in styles: an SVG
   * attribute like stroke doesn't read CSS variables, so the strokes are styles too.
   */
  private readonly selectionColor = "var(--ch-selection-color)";
  private selectedDatasetSourceJob: Job;

  // actually selected datasets
  selectedDatasets: Array<Dataset>;

  // Streams for selected datasets and selectedJobs
  selectedDatasets$: Observable<Array<Dataset>>;

  // var shiftKey, ctrlKey;
  scrollerDiv: d3.Selection<HTMLDivElement, {}, HTMLElement, {}>;
  zoomGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  toolTipDiv: d3.Selection<HTMLDivElement, {}, HTMLElement, {}>;

  d3DatasetNodesGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3PhenodataNodesGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3LinksGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3LinksDefsGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3CaptionsGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3PhenodataCaptionsGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3PhenodataWarningsGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3PhenodataLinksGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3LabelsGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3SelectionRectGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;
  d3ZoomBackgroundGroup: d3.Selection<SVGGElement, {}, HTMLElement, {}>;

  d3Links: d3.Selection<SVGLineElement, Link, SVGGElement, {}>;
  d3PhenodataLinks: d3.Selection<SVGLineElement, DatasetNode, SVGGElement, {}>;
  d3Captions: d3.Selection<SVGTextElement, DatasetNode, SVGGElement, {}>;
  d3PhenodataCaptions: d3.Selection<SVGTextElement, DatasetNode, SVGGElement, {}>;
  d3PhenodataWarnings: d3.Selection<SVGTextElement, DatasetNode, SVGGElement, {}>;
  d3DatasetNodes: d3.Selection<SVGRectElement, DatasetNode, SVGGElement, {}>;
  d3PhenodataNodes: d3.Selection<SVGRectElement, DatasetNode, SVGGElement, {}>;

  nodeWidth: number = this.workflowGraphService.nodeWidth;
  nodeHeight: number = this.workflowGraphService.nodeHeight;
  phenodataRadius = this.workflowGraphService.phenodataRadius;
  phenodataMargin = this.workflowGraphService.phenodataMargin;
  xMargin = this.workflowGraphService.xMargin;

  fontSize = 14;
  nodeRadius = 12;
  width: number;
  height: number;

  datasetNodes: Array<DatasetNode>;
  phenodataNodes: Array<DatasetNode>;
  links: Array<Link>;
  filter: Map<string, Dataset>;
  datasetTooltip: d3.Selection<HTMLDivElement, {}, HTMLElement, {}>;
  datasetTooltipTriangle: d3.Selection<HTMLDivElement, {}, HTMLElement, {}>;

  datasetToolTipArray: Array<DatasetNodeToolTip> = [];

  dragStarted: boolean;

  /*
   * How many pixels the mouse can move before a press counts as a drag. With d3's default 0, a
   * mouse that moves even one pixel between the press and the release makes a drag: d3 then
   * swallows the click, so a file isn't selected, and a press on the background makes a tiny box
   * selection instead of a background click.
   */
  private readonly clickDistance = 4;

  /*
   * Where the press of each drag gesture landed, by the gesture's identifier ("mouse" or the
   * touch id), in the graph coordinates and in screen pixels. d3 reports the moves within the
   * click distance too, so the handlers wait until the press has moved further.
   */
  private presses = new Map<string | number, { x: number; y: number; clientX: number; clientY: number }>();

  searchEnabled = false;

  /*
   * Signals, because the buttons of the session panel change them, and those clicks aren't events
   * of this view
   */
  readonly labelDisplayMode = signal<"dots" | "pills">("dots");
  readonly showLabelPanel = signal(true);

  // the labels that are in use in the session, for the legend
  readonly labelLegend = computed<Label[]>(() => {
    const sessionData = this.sessionData();
    const inUseIds = new Set<string>();
    sessionData.datasetsMap().forEach((dataset) => {
      (dataset.labelIds ?? []).forEach((id) => inUseIds.add(id));
    });
    return Array.from(sessionData.labelsMap().values())
      .filter((label) => inUseIds.has(label.labelId))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
  });

  // for the template: the service's selection is a store signal, the selectedDatasets field isn't
  readonly hasSelectedDatasets = computed(() => this.selectionService.selectedDatasets.length > 0);

  selectionRect: any;

  renameMenuItem: any;
  convertMenuItem: any;
  deleteMenuItem: any;
  exportMenuItem: any;
  historyMenuItem: any;
  groupsMenuItem: any;
  labelsMenuItem: any;
  dividerMenuItem: any;
  showJobMenuItem: any;
  selectChildrenMenuItem: any;
  copySelectedToNewSessionMenuItem: any;
  copySelectedToExistingSessionMenuItem: any;

  subscriptions: Array<Subscription> = [];

  private readonly unregisterHotkeys: Array<() => void> = [];

  static getOpacity(isVisible: boolean): number {
    if (isVisible) {
      return 1.0;
    }
    return 0.25;
  }

  static getToolTipOpacity(isVisible: boolean): number {
    if (isVisible) {
      return 0.75;
    }
    return 0.0;
  }

  ngOnInit(): void {
    this.selectedDatasets$ = this.store.select("selectedDatasets");

    // Load persisted label display preferences. Getters yield null when the
    // user has no preference recorded yet, in which case the existing
    // component defaults stay in effect.
    this.preferencesService.getLabelDisplayMode().subscribe((mode) => {
      if (mode != null) {
        this.labelDisplayMode.set(mode);
        this.renderLabels();
      }
    });
    this.preferencesService.getShowLabelPanel().subscribe((value) => {
      if (value != null) {
        this.showLabelPanel.set(value);
      }
    });

    const section = d3.select("#workflowvisualization");
    this.scrollerDiv = section.append("div").classed("scroller-div", true);

    // disable back and forward gestures in Safari
    this.nativeElementService.disableGestures(this.scrollerDiv.node());

    this.svg = this.scrollerDiv.append("svg");
    this.zoomGroup = this.svg.append("g");

    // background for listening background click and drags in dataset coordinates
    this.d3ZoomBackgroundGroup = this.zoomGroup.append("g").classed("zoom-background", true);

    // adding the tooltip div
    this.toolTipDiv = this.scrollerDiv.append("div").classed("dataset-tooltip-div", true);
    // this.toolTipDiv.id = "some_id";

    // order of these appends will determine the drawing order
    this.d3LinksGroup = this.zoomGroup.append("g").attr("class", "link").attr("id", "d3LinksGroup");
    this.d3PhenodataLinksGroup = this.zoomGroup
      .append("g")
      .attr("class", "phenodata link")
      .attr("id", "d3PhenodataLinksGroup");
    this.d3LinksDefsGroup = this.d3LinksGroup.append("defs");
    this.d3DatasetNodesGroup = this.zoomGroup
      .append("g")
      .attr("class", "dataset node")
      .attr("id", "d3DatasetNodesGroup");
    this.d3PhenodataNodesGroup = this.zoomGroup
      .append("g")
      .attr("class", "phenodata")
      .attr("id", "d3PhenodataNodesGroup");
    this.d3CaptionsGroup = this.zoomGroup.append("g").attr("class", "caption");
    this.d3PhenodataCaptionsGroup = this.zoomGroup.append("g").attr("class", "phenodataCaption");
    this.d3PhenodataWarningsGroup = this.zoomGroup.append("g").attr("class", "phenodataWarning");
    this.d3LabelsGroup = this.zoomGroup.append("g").attr("class", "labels");

    // remove old elements, otherwise jumping between Workflow and List tabs keeps adding more elements
    d3.select(".dataset-tooltip").remove();
    this.datasetTooltip = d3
      .select("body")
      .append("div")
      .attr("class", "dataset-tooltip")
      .style("opacity", 0)
      .html("tooltip");
    d3.select(".dataset-tooltip-triangle").remove();
    this.datasetTooltipTriangle = d3
      .select("body")
      .append("div")
      .attr("class", "dataset-tooltip-triangle")
      .style("opacity", 0)
      .html("\u25BC");

    this.d3SelectionRectGroup = this.zoomGroup.append("g").classed("selection-rect", true);

    this.initContextMenuItems();

    // needs to be before applyZoom if enabled is true
    // otherwise datasets is null when calculating scroll stuff
    this.update();

    this.applyZoom(this.defaultScale());
    this.onSearchChanged();

    if (this.enabled()) {
      this.subscriptions.push(
        this.sessionEventService.getDatasetStream().subscribe({
          next: () => {
            this.update();
            this.renderGraph();
            // dataset may have been moved outside of the svg area
            this.updateSvgSize();
          },
          error: (err) => this.errorService.showError("get dataset events failed", err),
        }),
      );

      this.subscriptions.push(
        this.sessionEventService.getLabelStream().subscribe({
          next: () => {
            // label name/color may have changed, redraw pills
            this.renderLabels();
          },
          error: (err) => this.errorService.showError("get label events failed", err),
        }),
      );

      this.subscriptions.push(
        this.selectedDatasets$.subscribe({
          next: (datasets: Array<Dataset>) => {
            this.selectedDatasets = datasets;
            this.update();

            // Skip rendering if context menu is opening (prevents DOM rebuild interference)
            if (!this.isContextMenuOpen) {
              this.renderGraph();
            }

            // update these to know if context menu items should be disabled or not
            this.selectedDatasetSourceJob = this.datasetContextMenuService.getSourceJob(
              this.selectedDatasets,
              this.sessionData().jobsMap(),
            );
          },
          error: (err) => this.errorService.showError("get dataset selections failed", err),
        }),
      );
    }

    // subscribe to data Selection tooltip show settings
    this.settingService.showDatasetSelectionTooltip$.subscribe((res: boolean) => {
      this.showDatasetSelectionTooltip = res;
      this.renderGraph();
    });

    //

    this.renderGraph();
    // how to call setScrollLimits() properly after the layout is done?
    // without this async call the scroll limits are initialized incorrectly and the view jumps on the first
    // pan or zoom
    setTimeout(() => {
      // check that the element isn't removed already (e.g. when removing many sessions fast)
      if (document.getElementById("d3DatasetNodesGroup")) {
        this.updateSvgSize();
      }
    }, 0);

    this.unregisterHotkeys.push(this.hotkeyService.register("l", "Open labels", () => this.toggleLabelsModal()));

    // d3-drag (on the workflow background and on dataset rects) calls
    // event.stopImmediatePropagation() on every mousedown, and during a drag
    // gesture on every mouseup (its mouseup listener sits on window in capture
    // phase, ahead of everything else), so ng-bootstrap's autoclose listeners
    // on document never see workflow-area pointer events. An open dropdown
    // would therefore stay open even when the user clearly clicks outside it.
    //
    // Close open dropdowns directly instead: a capture-phase listener on this
    // component's own element fires before d3-drag's target-phase handler can
    // stop the event, and DropdownCloseDirective relays the request to every
    // ngbDropdown. No mouseup handling is needed because the close decision is
    // made already on mousedown.
    this.elementRef.nativeElement.addEventListener("mousedown", this.closeDropdownsOnMousedown, true);
  }

  private readonly closeDropdownsOnMousedown = (event: MouseEvent): void => {
    // right-click doesn't autoclose dropdowns elsewhere (ng-bootstrap ignores
    // button 2), so keep the same behavior here
    if (event.button !== 2) {
      this.dropdownCloseService.closeOpenDropdowns();
    }
  };

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.zoomGroup) {
      // not yet initialized
      return;
    }

    if ("datasetSearch" in changes) {
      this.onSearchChanged();
    }
  }

  private onSearchChanged(): void {
    if (this.datasetSearch() != null && this.datasetSearch().trim().length > 0) {
      const filteredDatasets = this.pipeService.findDataset(
        UtilsService.mapValues(this.sessionData().datasetsMap()),
        this.datasetSearch(),
      );
      this.filter = UtilsService.arrayToMap(filteredDatasets, "datasetId");
      this.searchEnabled = true;
    } else {
      this.filter = null;
      this.searchEnabled = false;
    }
    this.renderGraph();
  }

  ngOnDestroy(): void {
    this.removeDatasetNodeToolTips();
    this.subscriptions.forEach((subs) => subs.unsubscribe());
    this.subscriptions = [];
    this.unregisterHotkeys.forEach((fn) => fn());
    this.elementRef.nativeElement.removeEventListener("mousedown", this.closeDropdownsOnMousedown, true);
  }

  zoomIn(): void {
    this.applyZoom((1 + this.zoomStepFactor) * this.zoomScale);
  }

  zoomOut(): void {
    this.applyZoom((1 - this.zoomStepFactor) * this.zoomScale);
  }

  resetZoomAndScroll(): void {
    // reset zoom
    const defaultScale = this.defaultScale();
    this.zoomGroup.attr("transform", "translate(0, 0) scale(" + defaultScale + ")");
    this.zoomScale = defaultScale;

    // reset scrolling
    const scroll = this.scrollerDiv.node();
    scroll.scrollLeft = 0;
    scroll.scrollTop = 0;

    this.updateSvgSize();
    this.onZoomInandOut();
  }

  /**
   * Apply zoom changes
   *
   * Calculate the new zoom scale, check limits and apply the new transformation.
   * The default d3 zoom implementation isn't used, because it uses scroll events.
   *
   * The scrolling position is adjusted to keep the center of the graph stationary
   * when zooming.
   */
  applyZoom(targetScale: number): void {
    // check if it is within limits
    let limitedTargetScale;
    if (targetScale < this.zoomMin) {
      limitedTargetScale = this.zoomMin;
    } else if (targetScale > this.zoomMax) {
      limitedTargetScale = this.zoomMax;
    } else {
      limitedTargetScale = targetScale;
    }

    // check if it is actually changing
    if (this.zoomScale && this.zoomScale === limitedTargetScale) {
      return;
    }
    // zoom
    this.zoomGroup.attr("transform", "translate(0, 0) scale(" + limitedTargetScale + ")");

    this.zoomScale = limitedTargetScale;
    this.onZoomInandOut(); // for managing the dataset search tooltips after zoom
    const oldZoomScale = this.zoomScale;

    // this.enables might be dealing with the scrolling, need to fix something here for find file tooltips

    if (this.enabled()) {
      // calculate oldzoom / newZoom factor for adjusting scrolling
      const factor = this.zoomScale / oldZoomScale;

      // adjust scrolling

      // coordinates of the viewport center
      const scroll = this.scrollerDiv.node();
      const centerX = scroll.scrollLeft + scroll.clientWidth / 2;
      const centerY = scroll.scrollTop + scroll.clientHeight / 2;

      // coordinates of the center after zooming
      const newCenterX = centerX * factor;
      const newCenterY = centerY * factor;

      // adjust scrolling to keep the center stationary
      scroll.scrollLeft = newCenterX - scroll.clientWidth / 2;
      scroll.scrollTop = newCenterY - scroll.clientHeight / 2;

      this.updateSvgSize();
    }
  }

  getParentSize(): ClientRect | DOMRect {
    return this.scrollerDiv.node().getBoundingClientRect();
  }

  getContentSize(): Dimension {
    // graph size in graph coordinates
    const width =
      Math.max(
        ...this.datasetNodes.map((d) =>
          this.datasetService.hasOwnPhenodata(d.dataset) ? d.x + this.nodeWidth + this.xMargin : d.x,
        ),
      ) +
      this.nodeWidth +
      15;
    const height = Math.max(...this.datasetNodes.map((d) => d.y)) + this.nodeHeight + 30;

    // graph size in pixels after the zoom
    const scaledWidth = width * this.zoomScale;
    const scaledHeight = height * this.zoomScale;

    return {
      width: scaledWidth,
      height: scaledHeight,
    };
  }

  getSvgSize(): Dimension {
    const parent = this.getParentSize();
    const content = this.getContentSize();

    // This sets limits for the scrolling.
    // It must be large enough to accommodate all the content, but let it still
    // fill the whole viewport if the content is smaller than the viewport.
    // Otherwise the content is centered.
    const translateWidth = _max([content.width, parent.width]);
    const translateHeight = _max([content.height, parent.height]);

    return { width: translateWidth, height: translateHeight };
  }

  /**
   * Update svg size
   *
   * Scrolling is done using the standard CSS overflow feature. When the content
   * changes (datasets added or moved) or the zoom changes, we must adjust the size
   * of the SVG element.
   *
   * This allows us to use the scroll events for actually scrolling and this should work
   * nicely on different devices. Usually d3 would use drag events for scrolling and implements
   * it with svg translates.
   */
  updateSvgSize(): void {
    const size = this.getSvgSize();

    this.svg.attr("width", size.width);
    this.svg.attr("height", size.height);

    this.updateZoomBackgroundSize(size.width / this.zoomScale, size.height / this.zoomScale);
  }

  /**
   *
   * @param width width of the whole view in dataset coordinates
   * @param height height of the whole view in dataset coordinates
   */
  updateZoomBackgroundSize(width, height) {
    this.d3ZoomBackgroundGroup.selectAll("rect").remove();

    // add an invisible rect for listening background events
    this.d3ZoomBackgroundGroup
      .append("rect")
      .attr("id", "background-listener")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", width)
      .attr("height", height)
      .attr("stroke", "none")
      .attr("fill-opacity", 0)
      .call(
        d3
          .drag()
          .clickDistance(this.clickDistance)
          .on("start", (event) => this.rememberPress(event))
          .on("drag", (event) => {
            // the selection rectangle starts from the press, not from where the click distance was passed
            const press = this.presses.get(event.identifier);
            if (this.selectionRect != null || this.isBeyondClickDistance(event)) {
              this.dragBackground(event.x, event.x - press.x, event.y, event.y - press.y);
            }
          })
          .on("end", (event) => {
            this.presses.delete(event.identifier);
            this.dragBackgroundEnd(event);
          }),
      );
  }

  update(): void {
    // layout new datasets or anything from the CLI client
    const jobsMap = this.sessionData().jobsMap();
    const datasetsMap = this.sessionData().datasetsMap();
    if (this.enabled()) {
      this.workflowGraphService.doAndSaveLayout(Array.from(datasetsMap.values()), datasetsMap, jobsMap);
    } else {
      // preview shouldn't update the data on server. The positions go to the map's own objects
      this.workflowGraphService.doLayout(Array.from(datasetsMap.values()), datasetsMap, jobsMap);
    }

    const datasetNodes = this.getDatasetNodes(
      this.sessionDataService.getCompleteDatasets(datasetsMap),
      jobsMap,
      this.modulesMap(),
    );

    const links = this.getLinks(datasetNodes);

    this.datasetNodes = datasetNodes;
    this.phenodataNodes = datasetNodes.filter((datasetNode) =>
      this.datasetService.hasOwnPhenodata(datasetNode.dataset),
    );
    this.links = links;
  }

  isSelectedDataset(dataset: Dataset): boolean {
    return this.enabled() && this.selectionService.isSelectedDatasetById(dataset.datasetId);
  }

  renderPhenodataNodes(): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    // store the selection of all existing and new elements
    this.d3PhenodataNodes = this.d3PhenodataNodesGroup
      .selectAll<SVGRectElement, {}>("rect")
      .data(this.phenodataNodes, (d: DatasetNode) => d.datasetId);

    // enter().append() creates elements for the new nodes, then merge old nodes to configure them all
    this.d3PhenodataNodes
      .enter()
      .append("rect")
      .merge(this.d3PhenodataNodes)
      .attr("x", (d) => this.getPhenodataX(d))
      .attr("y", (d) => this.getPhenodataY(d))
      .attr("id", (d) => "node_" + d.datasetId)
      // .attr("rx", this.nodeRadius)
      // .attr("ry", this.nodeRadius)
      .attr("width", this.nodeHeight)
      .attr("height", this.nodeHeight)
      // stroke and stroke width added
      .attr("stroke", (d) => d.color)
      .attr("stroke-width", "2")
      .attr("pointer-events", "all")
      //  .style("fill", d => d.color)
      .style("fill", (d) => (this.isSelectedDataset(d.dataset) ? this.selectionColor : "white"))
      .style("stroke", (d) => (this.isSelectedDataset(d.dataset) ? this.selectionColor : d.color))

      .style("opacity", (d) => WorkflowGraphComponent.getOpacity(!this.filter || this.filter.has(d.datasetId)))
      .on("mouseover", function (event, d) {
        if (!self.selectionService.isSelectedDatasetById(d.dataset.datasetId)) {
          d3.select(this).style("fill", "#e9ecef");
        }
        self.showTooltip(this, d, true);
      })
      .on("mouseout", function () {
        const selection = d3.select(this).node();
        if (!self.selectionService.isSelectedDatasetById(selection.id.split("_")[1])) {
          d3.select(this).style("fill", "white");
        }
        self.hideTooltip();
      })
      .classed("phenodata-node", true);

    this.d3PhenodataNodes.on("click", (event, d: DatasetNode) => {
      if (self.enabled()) {
        self.selectionHandlerService.clearJobSelection();
        if (!UtilsService.isCtrlKey(event)) {
          self.selectionHandlerService.clearDatasetSelection();
          self.selectionHandlerService.toggleDatasetSelection([d.dataset]);
          self.visualizationEventService.phenodataSelected(true);
        }
      }
    });

    this.d3PhenodataNodes.exit().remove();

    // update the scroll limits if datasets were added or removed
    if (!this.d3PhenodataNodes.enter().empty() || !this.d3PhenodataNodes.exit().empty()) {
      this.updateSvgSize();
    }
  }

  renderCaptions(): void {
    this.d3Captions = this.d3CaptionsGroup
      .selectAll<SVGTextElement, {}>("text")
      .data(this.datasetNodes, (d: DatasetNode) => d.datasetId);

    this.d3Captions
      .enter()
      .append("text")
      .merge(this.d3Captions)
      .text((d: DatasetNode) => UtilsService.getFileExtension(d.name).slice(0, 5))
      .attr("x", (d) => d.x + this.nodeWidth / 2)
      .attr("y", (d) => d.y + this.nodeHeight / 2 + this.fontSize / 4)
      .attr("font-size", (d) => {
        // use smaller font if the file extension is long
        if (UtilsService.getFileExtension(d.name).length <= 4) {
          return this.fontSize + "px";
        }
        return this.fontSize - 2 + "px";
      })
      // .attr("stroke", d => (this.isSelectedDataset(d.dataset) ? "2.0" : "1"))
      .attr("fill", (d) => (this.isSelectedDataset(d.dataset) ? "white" : "black"))
      .attr("font-weight", (d) => (this.isSelectedDataset(d.dataset) ? "600" : "400"))
      .attr("text-anchor", "middle")
      .style("pointer-events", "none")
      .style("opacity", (d) => WorkflowGraphComponent.getOpacity(!this.filter || this.filter.has(d.datasetId)));

    this.d3Captions.exit().remove();
  }

  renderPhenodataCaptions(): void {
    this.d3PhenodataCaptions = this.d3PhenodataCaptionsGroup
      .selectAll<SVGTextElement, {}>("text")
      .data(this.phenodataNodes, (d: DatasetNode) => d.datasetId);

    this.d3PhenodataCaptions
      .enter()
      .append("text")
      .merge(this.d3PhenodataCaptions)
      .text("P")
      .attr("x", (d) => this.getPhenodataCaptionX(d))
      .attr("y", (d) => this.getPhenodataCaptionY(d))
      .attr("font-size", this.fontSize + "px")
      .attr("fill", (d) => (this.isSelectedDataset(d.dataset) ? "white" : "black"))
      .attr("font-weight", (d) => (this.isSelectedDataset(d.dataset) ? "600" : "400"))
      .attr("text-anchor", "middle")
      .style("pointer-events", "none")
      .style("opacity", (d) => WorkflowGraphComponent.getOpacity(!this.filter || this.filter.has(d.datasetId)));

    this.d3PhenodataCaptions.exit().remove();
  }

  renderPhenodataWarnings(): void {
    this.d3PhenodataWarnings = this.d3PhenodataWarningsGroup
      .selectAll<SVGTextElement, {}>("text")
      .data(this.phenodataNodes, (d: DatasetNode) => d.datasetId);

    this.d3PhenodataWarnings
      .enter()
      .append("text")
      .merge(this.d3PhenodataWarnings)

      // .text((d: any) => "\uf071")
      .text(() => "\uf06a")

      .attr("x", (d) => this.getPhenodataCaptionX(d) + 14)
      .attr("y", (d) => this.getPhenodataCaptionY(d) + 10)
      .attr("class", "fa")
      .attr("font-size", this.fontSize + 2 + "px")
      .attr("fill", (d) => (this.datasetService.hasGroupColumn(d.dataset) ? "#ffc107" : "#0dcaf0"))
      .attr("stroke", (d) => (this.datasetService.hasGroupColumn(d.dataset) ? "#ffc107" : "#0dcaf0"))
      .attr("stroke-width", "0")
      .attr("text-anchor", "middle")
      .style("pointer-events", "none")
      .style("opacity", (d) => WorkflowGraphComponent.getOpacity(!this.filter || this.filter.has(d.datasetId)))
      .classed("invisible", (d) => this.datasetService.isPhenodataFilled(d.dataset));

    this.d3PhenodataWarnings.exit().remove();
  }

  renderDatasets(): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    // store the selection of all existing and new elements
    this.d3DatasetNodes = this.d3DatasetNodesGroup
      .selectAll<SVGRectElement, {}>("rect")
      .data(this.datasetNodes, (d: DatasetNode) => d.datasetId);

    // context menu items
    const menu =
      this.selectedDatasets && this.selectedDatasets.length > 1
        ? [
            this.groupsMenuItem,
            this.labelsMenuItem,

            this.selectChildrenMenuItem,
            this.copySelectedToNewSessionMenuItem,
            this.copySelectedToExistingSessionMenuItem,

            this.deleteMenuItem,
          ]
        : [
            this.renameMenuItem,
            this.convertMenuItem,
            this.groupsMenuItem,
            this.labelsMenuItem,
            this.exportMenuItem,
            this.historyMenuItem,
            this.dividerMenuItem,
            this.showJobMenuItem,
            this.selectChildrenMenuItem,
            this.copySelectedToNewSessionMenuItem,
            this.copySelectedToExistingSessionMenuItem,
            this.dividerMenuItem,
            this.deleteMenuItem,
          ];

    // enter().append() creates elements for the new nodes, then merge old nodes to configure them all
    this.d3DatasetNodes
      .enter()
      .append("rect")
      .merge(this.d3DatasetNodes)
      .attr("x", (d) => d.x)
      .attr("y", (d) => d.y)
      .attr("id", (d) => "node_" + d.datasetId)
      .attr("rx", this.nodeRadius)
      .attr("ry", this.nodeRadius)
      .attr("width", this.nodeWidth)
      .attr("height", this.nodeHeight)
      // stroke and stroke width added
      .style("stroke", (d) => (this.isSelectedDataset(d.dataset) ? this.selectionColor : d.color))
      .attr("stroke-width", "3")
      .attr("pointer-events", "all")
      .style("fill", (d) => (this.isSelectedDataset(d.dataset) ? this.selectionColor : "white"))
      .style("opacity", (d) =>
        WorkflowGraphComponent.getOpacity(!this.searchEnabled || (this.filter && this.filter.has(d.datasetId))),
      )
      // .classed("selected-dataset", d => this.isSelectedDataset(d.dataset))
      .on("mousedown", (event, d) => {
        // Handle right-click (button 2) - update selection immediately for visual feedback
        if (event.button === 2) {
          self.lastContextMenuEvent = event;

          const isAlreadySelected = self.selectionService.isSelectedDatasetById(d.dataset.datasetId);

          if (!isAlreadySelected) {
            const isCtrlPressed = UtilsService.isCtrlKey(event);

            if (isCtrlPressed) {
              // Ctrl+right-click: add to selection
              const newSelection = [...self.selectionService.selectedDatasets, d.dataset];
              self.pendingContextMenuSelection = newSelection;
              self.selectionHandlerService.setDatasetSelection(newSelection);
            } else {
              // Normal right-click: replace selection
              self.selectionHandlerService.clearJobSelection();
              self.pendingContextMenuSelection = [d.dataset];
              self.selectionHandlerService.setDatasetSelection([d.dataset]);
            }

            // Wait for next tick to allow one render, then block further renders
            setTimeout(() => {
              self.isContextMenuOpen = true;
            }, 0);
          } else {
            // Already selected: keep current selection
            self.pendingContextMenuSelection = self.selectionService.selectedDatasets;
            self.isContextMenuOpen = true; // Block renders immediately for already-selected items
          }
        }
      })
      .on(
        "contextmenu",
        d3ContextMenu(menu, {
          onOpen: () => {
            // Set flag to prevent renders while menu is open
            self.isContextMenuOpen = true;
          },
          onClose: () => {
            this.isContextMenuOpen = false;
            this.lastContextMenuEvent = null;
            this.pendingContextMenuSelection = null;
            // Re-render to ensure everything is in sync
            self.renderGraph();
          },
        }),
      )
      .on("mouseover", function (event, d) {
        if (!self.selectionService.isSelectedDatasetById(d.dataset.datasetId)) {
          d3.select(this).style("fill", "#e9ecef");
        }
        if (self.enabled()) {
          d3.select(this).classed("hovering-dataset", true);
          self.showTooltip(this, d, false);
        }
      })
      .on("mouseout", function () {
        const selection = d3.select(this).node();
        if (!self.selectionService.isSelectedDatasetById(selection.id.split("_")[1])) {
          d3.select(this).style("fill", "white");
        }

        if (self.enabled()) {
          d3.select(this).classed("hovering-dataset", false);
          self.hideTooltip();
        }
      })
      .on("click", (event, d) => {
        if (self.enabled()) {
          self.selectionHandlerService.clearJobSelection();
          if (!UtilsService.isCtrlKey(event)) {
            self.selectionHandlerService.clearDatasetSelection();
          }
          self.selectionHandlerService.toggleDatasetSelection([d.dataset]);
        }
      })
      .call(
        d3
          .drag()
          .clickDistance(this.clickDistance)
          .on("start", (event) => self.rememberPress(event))
          .on("drag", (event, d: DatasetNode) => {
            // don't allow datasets to be moved from the unselected dataset
            if (!self.isSelectedDataset(d.dataset)) {
              return;
            }
            if (self.dragStarted) {
              self.dragNodes(event.x, event.dx, event.y, event.dy);
            } else if (self.isBeyondClickDistance(event)) {
              self.dragStarted = true;
              self.hideTooltip(0);
              // the first move takes the datasets the whole way from the press
              const press = self.presses.get(event.identifier);
              self.dragNodes(event.x, event.x - press.x, event.y, event.y - press.y);
            }
          })
          .on("end", function (event, d: DatasetNode) {
            self.presses.delete(event.identifier);
            // check the flag to differentiate between drag and click events
            if (self.dragStarted) {
              self.dragStarted = false;
              self.dragEnd();
              self.showTooltip(this, d, false, 0);
            }
          }),
      );

    this.datasetToolTipArray = [];

    if (self.searchEnabled) {
      const datasetClientRects = this.getDatasetClientRects();
      const svgClientRect = this.svg.node().getBoundingClientRect();

      this.d3DatasetNodes.each(function (d, i) {
        const selection = d3.select(this).node();
        self.createTooltipById(selection, d, i, datasetClientRects, svgClientRect);
      });
    }

    const toolTipClientRects = this.getToolTipBoundingClientRects();

    // Show search Tooltips
    this.d3DatasetNodes.each((d, i) => {
      if (self.searchEnabled) {
        self.showToolTipByIdForSearch(d, i, toolTipClientRects);
      }
    });

    this.d3DatasetNodes.exit().remove();

    // update the scroll limits if datasets were added or removedn
    if (!this.d3DatasetNodes.enter().empty() || !this.d3DatasetNodes.exit().empty()) {
      this.updateSvgSize();
    }
  }

  /*
   * The press of a drag gesture, which the touch events carry in their changed touches, the mouse
   * events in the event itself.
   */
  private static clientPoint(event: d3.D3DragEvent<Element, unknown, unknown>): { x: number; y: number } {
    const source = event.sourceEvent;
    const touch: Touch = source.changedTouches
      ? Array.from(source.changedTouches as TouchList).find((t) => t.identifier === event.identifier)
      : null;
    const point = touch ?? source;
    return { x: point.clientX, y: point.clientY };
  }

  private rememberPress(event: d3.D3DragEvent<Element, unknown, unknown>): void {
    const client = WorkflowGraphComponent.clientPoint(event);
    this.presses.set(event.identifier, { x: event.x, y: event.y, clientX: client.x, clientY: client.y });
  }

  /*
   * Whether the gesture has moved further from its press than the click distance. Measured in the
   * same screen pixels and in the same way as d3 decides whether to swallow the click, so that the
   * two always agree: a gesture is either a drag or a click, never both.
   */
  private isBeyondClickDistance(event: d3.D3DragEvent<Element, unknown, unknown>): boolean {
    const press = this.presses.get(event.identifier);
    const client = WorkflowGraphComponent.clientPoint(event);
    const dx = client.x - press.clientX;
    const dy = client.y - press.clientY;
    return dx * dx + dy * dy > this.clickDistance * this.clickDistance;
  }

  dragBackground(x: number, dx: number, y: number, dy: number): void {
    if (this.selectionRect == null) {
      this.selectionRect = {
        startX: x - dx,
        startY: y - dy,
      };
    }

    const currentX = x;
    const currentY = y;

    this.selectionRect.minX = Math.min(this.selectionRect.startX, currentX);
    const maxX = Math.max(this.selectionRect.startX, currentX);
    this.selectionRect.width = maxX - this.selectionRect.minX;
    this.selectionRect.minY = Math.min(this.selectionRect.startY, currentY);
    const maxY = Math.max(this.selectionRect.startY, currentY);
    this.selectionRect.height = maxY - this.selectionRect.minY;

    this.d3SelectionRectGroup.select("#selection-rect").remove();

    this.d3SelectionRectGroup
      .append("rect")
      .attr("id", "selection-rect")
      .attr("x", this.selectionRect.minX)
      .attr("y", this.selectionRect.minY)
      .attr("width", this.selectionRect.width)
      .attr("height", this.selectionRect.height)
      .attr("stroke", "black")
      .attr("stroke-width", "1")
      .attr("fill", "none")
      .attr("stroke-dasharray", "4");
  }

  dragBackgroundEnd(event) {
    // if not a simple click event
    if (this.selectionRect) {
      this.d3SelectionRectGroup.select("#selection-rect").remove();

      const selection = [];

      if (UtilsService.isCtrlKey(event.sourceEvent)) {
        selection.push(...this.selectionService.selectedDatasets);
      }

      selection.push(
        ...this.datasetNodes
          .filter((n) =>
            this.workflowGraphService.intersectsNode(
              n.dataset,
              this.selectionRect.minX,
              this.selectionRect.minY,
              this.selectionRect.width,
              this.selectionRect.height,
            ),
          )
          .map((n) => n.dataset),
      );

      this.selectionHandlerService.setDatasetSelection(selection);

      this.selectionRect = null;
    } else if (!this.isContextMenuOpen) {
      // Listen for background clicks
      // Don't do anything if the context menu is open, because then the user clicked just to close
      // it. Listen for mousedown events like the context menu. This listener seems to be fired before the
      // contextMenu onClose, so the isContextMenuOpen does what it says. Using stopPropagation() etc.
      // in the context menu onClose doesn't help also, because this was called earlier.
      this.selectionHandlerService.clearDatasetSelection();
      this.selectionHandlerService.clearJobSelection();
    }
  }

  // Function to describe drag behavior
  // noinspection JSUnusedLocalSymbols
  dragNodes(x: number, dx: number, y: number, dy: number): void {
    const selectedDatasets = this.d3DatasetNodes.filter((d: DatasetNode) =>
      this.selectionService.isSelectedDatasetById(d.dataset.datasetId),
    );

    // make sure the datasets aren't moved to negative coordinates
    const datasetArray = [];
    selectedDatasets.each((d) => datasetArray.push(d));

    const minX = d3.min(datasetArray, (d) => d.x);
    const minY = d3.min(datasetArray, (d) => d.y);

    const clampedDx =
      minX + dx < this.workflowGraphService.nodeMinX ? -(minX - this.workflowGraphService.nodeMinX) : dx;
    const clampedDy =
      minY + dy < this.workflowGraphService.nodeMinY ? -(minY - this.workflowGraphService.nodeMinY) : dy;

    selectedDatasets
      .attr("x", (d) => {
        d.x += clampedDx;
        return d.x;
      })
      .attr("y", (d) => {
        d.y += clampedDy;
        return d.y;
      });

    this.d3Captions
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("x", (d) => d.x + this.nodeWidth / 2)
      .attr("y", (d) => d.y + this.nodeHeight / 2 + this.fontSize / 4);

    this.d3PhenodataNodes
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("x", (d) => this.getPhenodataX(d))
      .attr("y", (d) => this.getPhenodataY(d));

    this.d3PhenodataCaptions
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("x", (d) => this.getPhenodataCaptionX(d))
      .attr("y", (d) => this.getPhenodataCaptionY(d));

    this.d3PhenodataWarnings
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("x", (d) => this.getPhenodataWarningX(d))
      .attr("y", (d) => this.getPhenodataWarningY(d));

    this.d3PhenodataLinks
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("x1", (d) => this.getPhenodataLinkSourceX(d))
      .attr("y1", (d) => this.getPhenodataLinkY(d))
      .attr("x2", (d) => this.getPhenodataLinkTargetX(d))
      .attr("y2", (d) => this.getPhenodataLinkY(d));

    this.d3Links
      .filter((d: Link) => this.selectionService.isSelectedDatasetById(d.source.dataset.datasetId))
      .attr("x1", (d) => d.source.x + this.nodeWidth / 2)
      .attr("y1", (d) => d.source.y + this.nodeHeight);

    this.d3Links
      .filter((d: Link) =>
        this.isDatasetNode(d.target) ? this.selectionService.isSelectedDatasetById(d.target.dataset.datasetId) : false,
      )
      .attr("x2", (d) => d.target.x + this.nodeWidth / 2)
      .attr("y2", (d) => d.target.y);

    // move only the dragged nodes' label groups by updating their transforms,
    // instead of rebuilding the whole label layer on every drag tick
    this.updateDraggedLabelPositions();
  }

  renderLinks(): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    // building the arrows for the link end
    this.d3LinksDefsGroup
      .selectAll("marker")
      .data(["end"])
      .enter()
      .append("marker")
      .attr("id", String)
      .attr("viewBox", "-7 -7 14 14")
      .attr("refX", 6)
      .attr("refY", 0)
      .attr("markerWidth", 7)
      .attr("markerHeight", 7)
      .attr("orient", "auto")
      .append("path")
      .attr("d", "M 0,0 m -7,-7 L 7,0 L -7,7 Z")
      .style("fill", "#555")
      .style("opacity", () => WorkflowGraphComponent.getOpacity(!this.searchEnabled));

    // Define the xy positions of the link
    this.d3Links = this.d3LinksGroup.selectAll<SVGLineElement, {}>("line").data(this.links);

    this.d3Links
      .enter()
      .append("line")
      .merge(this.d3Links)
      .attr("x1", (d) => d.source.x + this.nodeWidth / 2)
      .attr("y1", (d) => d.source.y + this.nodeHeight)
      .attr("x2", (d) => d.target.x + this.nodeWidth / 2)
      .attr("y2", (d) => d.target.y)
      .style("opacity", () => WorkflowGraphComponent.getOpacity(!this.searchEnabled))

      .on("click", (event, d) => {
        self.selectionHandlerService.setJobSelection([d.target.sourceJob]);
      })
      .on("mouseover", function () {
        if (self.enabled()) {
          d3.select(this).classed("hovering-job", true);
        }
      })
      .on("mouseout", function () {
        if (self.enabled()) {
          d3.select(this).classed("hovering-job", false);
        }
      })
      .style("marker-end", "url(#end)");

    this.d3Links.exit().remove();
  }

  renderPhenodataLinks(): void {
    // Define the xy positions of the link
    this.d3PhenodataLinks = this.d3PhenodataLinksGroup.selectAll<SVGLineElement, {}>("line").data(this.phenodataNodes);

    this.d3PhenodataLinks
      .enter()
      .append("line")
      .merge(this.d3PhenodataLinks)
      .attr("x1", (d) => this.getPhenodataLinkSourceX(d))
      .attr("y1", (d) => this.getPhenodataLinkY(d))
      .attr("x2", (d) => this.getPhenodataLinkTargetX(d))
      .attr("y2", (d) => this.getPhenodataLinkY(d))
      .style("opacity", () => WorkflowGraphComponent.getOpacity(!this.searchEnabled))
      .style("stroke-dasharray", "3, 3");

    this.d3PhenodataLinks.exit().remove();
  }

  dragEnd(): void {
    // update positions of all selected datasets to the server

    const datasetNodes = [];

    this.d3DatasetNodes
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .each((d) => {
        if (d.dataset) {
          datasetNodes.push(d);
        }
      });

    const originalDatasets = datasetNodes.map((d) => cloneDeep(d.dataset));

    // this are SessionData instances. Update those immediately to avoid datasets jumping back and forth
    // when moving many datasets at the same time
    const movedDatasets = datasetNodes.map((d) => {
      d.dataset.x = d.x;
      d.dataset.y = d.y;
      return d.dataset;
    });

    this.sessionDataService.updateDatasets(movedDatasets).subscribe({
      error: (err) => {
        this.restErrorService.showError("dataset upate error", err);

        // update failed. Restore the original positions
        this.sessionData().datasetsMap.update((m) => {
          const restored = new Map(m);
          originalDatasets.forEach((d) => restored.set(d.datasetId, d));
          return restored;
        });
        this.update();
        this.renderGraph();
      },
    });

    // update scroll limits if datasets were moved
    this.updateSvgSize();
  }

  renderGraph(): void {
    // before rendering the graph, remove the previously added tooltip divs
    this.removeDatasetNodeToolTips();
    this.renderLinks();
    this.renderDatasets();
    this.renderPhenodataNodes();
    this.renderPhenodataCaptions();
    this.renderPhenodataLinks();
    this.renderPhenodataWarnings();
    this.renderCaptions();
    this.renderLabels();
  }

  toggleLabelDisplayMode(): void {
    this.labelDisplayMode.update((mode) => (mode === "dots" ? "pills" : "dots"));
    this.renderLabels();
    this.preferencesService.setLabelDisplayMode(this.labelDisplayMode());
  }

  toggleLabelPanel(): void {
    this.showLabelPanel.update((show) => !show);
    this.preferencesService.setShowLabelPanel(this.showLabelPanel());
  }

  renderLabels(): void {
    if (!this.d3LabelsGroup) {
      return;
    }
    // simple full re-render: labels change rarely vs. positions
    this.d3LabelsGroup.selectAll("*").remove();

    // Force dots in read-only mode (the session-list preview), so a saved
    // "pills" preference doesn't leak into the preview.
    if (this.labelDisplayMode() === "dots" || !this.enabled()) {
      this.renderLabelDots();
    } else {
      this.renderLabelPills();
    }
  }

  legendDotColor(label: Label): string {
    return resolveLabelColor(label.color);
  }

  openLabelsModal(): void {
    this.datasetModalService.openLabelsModal(this.selectedDatasets ?? [], this.sessionData());
  }

  toggleLabelOnSelection(label: Label): void {
    this.labelsContextMenuService.toggleLabel(this.selectedDatasets ?? [], label, this.sessionData()).subscribe();
  }

  toggleLabelsModal(): void {
    this.datasetModalService.toggleLabelsModal(this.selectedDatasets ?? [], this.sessionData());
  }

  // Per-node container for a node's label dots/pills. Children are drawn at
  // node-relative coordinates and the container's transform places them at the
  // node, so dragging only needs to update the transform (see
  // updateDraggedLabelPositions) instead of rebuilding the whole layer.
  private createNodeLabelGroup(node: DatasetNode): d3.Selection<SVGGElement, DatasetNode, HTMLElement, {}> {
    const opacity = WorkflowGraphComponent.getOpacity(!this.filter || this.filter.has(node.datasetId));
    return this.d3LabelsGroup
      .append("g")
      .attr("class", "node-labels")
      .datum(node)
      .attr("transform", `translate(${node.x},${node.y})`)
      .style("opacity", opacity);
  }

  // Move the label groups of the dragged (selected) nodes by updating their
  // transforms only, mirroring how captions and links are repositioned during
  // a drag. Avoids the full label-layer rebuild on every drag tick.
  private updateDraggedLabelPositions(): void {
    if (!this.d3LabelsGroup) {
      return;
    }
    this.d3LabelsGroup
      .selectAll<SVGGElement, DatasetNode>("g.node-labels")
      .filter((d) => this.selectionService.isSelectedDatasetById(d.dataset.datasetId))
      .attr("transform", (d) => `translate(${d.x},${d.y})`);
  }

  private renderLabelDots(): void {
    const labelsMap = this.sessionData().labelsMap();
    const maxVisible = 5;
    const dotRadius = 7; // diameter matches the pill height (14)
    const dotStep = 7; // horizontal advance per stacked dot; smaller = more overlap, last dot fully visible
    const dotOverlap = 5; // pull dots up so they overlap the node's bottom edge by this much

    this.datasetNodes.forEach((node: DatasetNode) => {
      const labels = getSortedLabels(node.dataset.labelIds, labelsMap);
      if (labels.length === 0) {
        return;
      }
      const visible: Label[] = labels.slice(0, maxVisible);
      const overflow = labels.length - visible.length;

      // node-relative coordinates; createNodeLabelGroup's transform positions them
      const centerY = this.nodeHeight - dotOverlap + dotRadius;
      let cursorX = dotRadius;

      const group = this.createNodeLabelGroup(node);

      visible.forEach((label: Label) => {
        const colorBg = resolveLabelColor(label.color);
        const g = group.append("g");
        g.append("circle")
          .attr("cx", cursorX)
          .attr("cy", centerY)
          .attr("r", dotRadius)
          .style("fill", colorBg)
          .style("stroke", "#ffffff")
          .style("stroke-width", "1");
        g.append("title").text(label.name ?? "");
        cursorX += dotStep;
      });

      if (overflow > 0) {
        const hiddenLabels = labels
          .slice(maxVisible)
          .map((l: Label) => l.name ?? "")
          .join(", ");
        const g = group.append("g");
        g.append("circle")
          .attr("cx", cursorX)
          .attr("cy", centerY)
          .attr("r", dotRadius)
          .style("fill", OVERFLOW_LABEL_COLOR)
          .style("stroke", "#ffffff")
          .style("stroke-width", "1");
        g.append("text")
          .attr("x", cursorX)
          .attr("y", centerY + 3)
          .attr("text-anchor", "middle")
          .attr("font-size", "9px")
          .attr("font-weight", "500")
          .style("fill", textColorForBackground(OVERFLOW_LABEL_COLOR))
          .style("pointer-events", "none")
          .text("+" + overflow);
        g.append("title").text(hiddenLabels);
      }
    });
  }

  private renderLabelPills(): void {
    const labelsMap = this.sessionData().labelsMap();
    const maxVisible = 2;
    const pillHeight = 14;
    const pillStep = 17; // horizontal advance per stacked pill; ~2 chars of the pill underneath remain visible
    const pillOverlap = 5; // pull the top of the stack up so it overlaps the node's bottom edge (matches dot rendering)
    const horizontalPadding = 6;
    const pillFontSize = 10;
    const maxPillWidth = 40; // cap so long names don't bleed into neighbouring nodes' pills

    this.datasetNodes.forEach((node: DatasetNode) => {
      const labels = getSortedLabels(node.dataset.labelIds, labelsMap);
      if (labels.length === 0) {
        return;
      }
      const visible: Label[] = labels.slice(0, maxVisible);
      const overflow = labels.length - visible.length;

      // node-relative coordinates; createNodeLabelGroup's transform positions them
      const baseY = this.nodeHeight - pillOverlap;
      let cursorX = 0;

      const group = this.createNodeLabelGroup(node);

      visible.forEach((label: Label) => {
        const bg = resolveLabelColor(label.color);
        const fg = textColorForBackground(bg);
        const fullText = label.name ?? "";
        const text = this.truncateToWidth(fullText, pillFontSize, horizontalPadding, maxPillWidth);
        const pillWidth = this.estimatePillWidth(text, pillFontSize, horizontalPadding);
        const g = group.append("g");
        g.append("rect")
          .attr("x", cursorX)
          .attr("y", baseY)
          .attr("width", pillWidth)
          .attr("height", pillHeight)
          .attr("rx", pillHeight / 2)
          .attr("ry", pillHeight / 2)
          .style("fill", bg)
          .style("stroke", "#ffffff")
          .style("stroke-width", "1");
        g.append("text")
          .attr("x", cursorX + pillWidth / 2)
          .attr("y", baseY + pillHeight / 2 + pillFontSize / 3)
          .attr("text-anchor", "middle")
          .attr("font-size", pillFontSize + "px")
          .attr("font-weight", "500")
          .style("fill", fg)
          .style("pointer-events", "none")
          .text(text);
        // native SVG tooltip
        g.append("title").text(fullText);
        cursorX += pillStep;
      });

      if (overflow > 0) {
        const hiddenLabels = labels
          .slice(maxVisible)
          .map((l: Label) => l.name ?? "")
          .join(", ");
        const overflowText = "+" + overflow;
        const pillWidth = this.estimatePillWidth(overflowText, pillFontSize, horizontalPadding);
        const g = group.append("g");
        g.append("rect")
          .attr("x", cursorX)
          .attr("y", baseY)
          .attr("width", pillWidth)
          .attr("height", pillHeight)
          .attr("rx", pillHeight / 2)
          .attr("ry", pillHeight / 2)
          .style("fill", OVERFLOW_LABEL_COLOR)
          .style("stroke", "#ffffff")
          .style("stroke-width", "1");
        g.append("text")
          .attr("x", cursorX + pillWidth / 2)
          .attr("y", baseY + pillHeight / 2 + pillFontSize / 3)
          .attr("text-anchor", "middle")
          .attr("font-size", pillFontSize + "px")
          .attr("font-weight", "500")
          .style("fill", textColorForBackground(OVERFLOW_LABEL_COLOR))
          .style("pointer-events", "none")
          .text(overflowText);
        g.append("title").text(hiddenLabels);
      }
    });
  }

  private truncateToWidth(text: string, fontSize: number, padding: number, maxWidth: number): string {
    const value = text ?? "";
    if (this.estimatePillWidth(value, fontSize, padding) <= maxWidth) {
      return value;
    }
    const maxTextWidth = maxWidth - padding * 2;
    const maxChars = Math.max(1, Math.floor(maxTextWidth / (fontSize * 0.55)) - 1);
    return value.slice(0, maxChars).trimEnd() + "…";
  }

  private estimatePillWidth(text: string, fontSize: number, padding: number): number {
    // rough estimate without measuring DOM: avg char width ~0.55 * fontSize
    const textWidth = (text ?? "").length * fontSize * 0.55;
    return Math.max(fontSize + padding * 2, Math.ceil(textWidth + padding * 2));
  }

  getDatasetNodes(
    datasetsMap: ReadonlyMap<string, Dataset>,
    jobsMap: ReadonlyMap<string, Job>,
    modulesMap: Map<string, Module>,
  ): DatasetNode[] {
    const datasetNodes: DatasetNode[] = [];
    datasetsMap.forEach((dataset: Dataset) => {
      let color: string = "gray";
      let sourceJob = null;

      if (dataset.sourceJob) {
        // should we search color even if sourceJob not in jobsMap?
        if (jobsMap.has(dataset.sourceJob)) {
          sourceJob = jobsMap.get(dataset.sourceJob);
          const foundColor = this.getDatasetColor(dataset, sourceJob, modulesMap);
          if (foundColor != null) {
            color = foundColor;
          }
        }
      }
      // when opening a session file, datasets may be without names for some time
      const name = dataset.name ? dataset.name : "";

      datasetNodes.push({
        x: dataset.x,
        y: dataset.y,
        name,
        extension: UtilsService.getFileExtension(name),
        source: null,
        target: null,
        sourceJob,
        color,
        dataset,
        datasetId: dataset.datasetId,
        created: dataset.created,
      } as DatasetNode);
    });

    return datasetNodes;
  }

  getLinks(nodes: Node[]): Link[] {
    const links: Link[] = [];

    // map for searching source
    const datasetNodesMap = new Map();
    nodes.forEach((node: DatasetNode) => {
      if (node.dataset) {
        datasetNodesMap.set(node.dataset.datasetId, node);
      }
    });

    nodes.forEach((targetNode: Node) => {
      if (targetNode.sourceJob) {
        const sourceJob = targetNode.sourceJob;
        // iterate over the inputs of the source job
        sourceJob.inputs.forEach((jobInput) => {
          const sourceNode = datasetNodesMap.get(jobInput.datasetId);
          if (sourceNode && targetNode) {
            links.push({
              source: sourceNode,
              target: targetNode,
            } as Link);
          } else {
            // log.info("source node not found", sourceNode);
          }
        });
        if (sourceJob.inputs.length === 0) {
          // log.info('source job doesn\'t have inputs', sourceJob);
        }
      } else {
        // log.info("no source job for ", targetNode);
      }
    });

    return links;
  }

  showTooltip(element: Element, dataset: DatasetNode, isPhenodatanode: boolean, delay = 200): void {
    const datasetLeft = element.getBoundingClientRect().left;
    const datasetTop = element.getBoundingClientRect().top;
    const datasetWidth = element.getBoundingClientRect().width;
    const triangleHeight = this.datasetTooltipTriangle.node().getBoundingClientRect().height;
    const triangleWidth = this.datasetTooltipTriangle.node().getBoundingClientRect().width;

    this.datasetTooltip.transition().duration(delay).style("opacity", 0.9);

    if (dataset && !isPhenodatanode) {
      this.datasetTooltip.html(this.buildTooltipHtml(dataset));
    }

    if (isPhenodatanode) {
      this.datasetTooltip.text(`phenodata-${dataset.name}`);
    }

    // measure after setting the content so the height reflects the new content, not the previous hover's
    const tooltipHeight = this.datasetTooltip.node().getBoundingClientRect().height;

    this.datasetTooltip
      .style("left", datasetLeft - 5 + "px")
      .style("top", datasetTop - tooltipHeight - triangleHeight + 3 + "px");

    this.datasetTooltipTriangle.transition().duration(delay).style("opacity", 0.9);
    this.datasetTooltipTriangle
      .html("\u25BC")
      .style("left", datasetLeft + datasetWidth / 2 - triangleWidth / 4 + "px")
      .style("top", datasetTop - triangleHeight + "px");
  }

  hideTooltip(delay = 500): void {
    this.datasetTooltip.transition().duration(delay).style("opacity", 0);
    this.datasetTooltipTriangle.transition().duration(delay).style("opacity", 0);
  }

  private buildTooltipHtml(node: DatasetNode): string {
    const labels = getSortedLabels(node.dataset.labelIds, this.sessionData().labelsMap());
    const name = escapeHtml(node.name ?? "");
    if (labels.length === 0) {
      return name;
    }
    const rows = labels
      .map((label) => {
        const color = resolveLabelColor(label.color);
        const dot =
          `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;` +
          `background:${color};margin-right:4px;vertical-align:middle"></span>`;
        return `<div>${dot}${escapeHtml(label.name ?? "")}</div>`;
      })
      .join("");
    return `<div style="text-align:left;">${name}<div style="margin-top:2px;color:rgba(255,255,255,0.7);font-size:11px;">${rows}</div></div>`;
  }

  // creating tooltip for every node which will be hidden and when search is enabled, it will be shown
  createTooltipById(
    element,
    dataset: DatasetNode,
    id,
    datasetClientRects: Map<string, ClientRect>,
    svgClientRect: ClientRect,
  ): void {
    const tooltip = new DatasetNodeToolTip();
    this.datasetToolTipArray[id] = tooltip;
    this.datasetToolTipArray[id].datasetId = dataset.datasetId;
    this.datasetToolTipArray[id].datasetName = dataset.name;

    // append tooltips to scolling div
    this.datasetToolTipArray[id].dataNodeToolTip = this.toolTipDiv
      .append("div")
      .attr("class", "dataset-node-tooltip")
      .attr("id", dataset.datasetId)
      .style("opacity", 0)
      .text(dataset.name);

    const datasetLeft = datasetClientRects.get(dataset.datasetId).left;
    const datasetTop = datasetClientRects.get(dataset.datasetId).top;

    const tooltipHeight = 24;

    this.datasetToolTipArray[id].dataNodeToolTip
      .style("left", datasetLeft - svgClientRect.left - 5 + "px")
      .style("top", datasetTop - svgClientRect.top - tooltipHeight + 2 + "px");
  }

  showToolTipByIdForSearch(d, i, toolTipClientRects: Map<string, ClientRect>): void {
    //  Before showing the tooltip, we need to adjust the width so that in case of multiple tooltip in one row it nor get cluttere
    this.setCurrentToolTipName(i, toolTipClientRects);
    this.datasetToolTipArray[i].dataNodeToolTip.style("opacity", () =>
      WorkflowGraphComponent.getToolTipOpacity(this.filter.has(d.datasetId)),
    );
  }

  showToolTipByIdForSelection(toolTipClientRects: Map<string, ClientRect>): void {
    for (let k = 0; k < this.selectedDatasets.length; k++) {
      this.setCurrentToolTipName(
        this.datasetToolTipArray.findIndex(
          (datasetToolTip) => datasetToolTip.datasetId === this.selectedDatasets[k].datasetId,
        ),
        toolTipClientRects,
      );
      this.datasetToolTipArray
        .find((datasetToolTip) => datasetToolTip.datasetId === this.selectedDatasets[k].datasetId)
        .dataNodeToolTip.style("opacity", 0.75);
    }
  }

  hideToolTipById(d, i): void {
    this.datasetToolTipArray[i].dataNodeToolTip.style("opacity", 0);
  }

  removeDatasetNodeToolTips(): void {
    const elements = document.getElementsByClassName("dataset-node-tooltip");
    while (elements.length > 0) {
      elements[0].parentNode.removeChild(elements[0]);
    }
  }

  onZoomInandOut(): void {
    const tooltipHeight = this.datasetTooltip.node().getBoundingClientRect().height;

    const toolTipClientRects = this.getToolTipBoundingClientRects();

    for (let i = 0; i < this.datasetToolTipArray.length; i++) {
      const isInSearch = this.filter != null && this.filter.has(this.datasetToolTipArray[i].datasetId);
      const isSelected =
        this.selectedDatasets.filter((dataset) => dataset.datasetId === this.datasetToolTipArray[i].datasetId).length >
        0;
      if (isInSearch || isSelected) {
        let datasetLeft;
        let datasetTop;
        const element = document.getElementById("node_" + this.datasetToolTipArray[i].datasetId);
        if (element) {
          datasetLeft = element.getBoundingClientRect().left;
          datasetTop = element.getBoundingClientRect().top;
          this.datasetToolTipArray[i].dataNodeToolTip
            .style("left", datasetLeft - this.svg.node().getBoundingClientRect().left - 5 + "px")
            .style("top", datasetTop - this.svg.node().getBoundingClientRect().top - tooltipHeight + 2 + "px");
        }
        this.setCurrentToolTipName(i, toolTipClientRects);
      }
    }
  }

  getDatasetClientRects(): Map<string, ClientRect> {
    const datasetClientRects = new Map<string, ClientRect>();
    this.d3DatasetNodes.each(function (d) {
      const selection = d3.select(this).node();
      datasetClientRects.set(d.datasetId, selection.getBoundingClientRect());
    });
    return datasetClientRects;
  }

  /**
   * Get all rects in one go to avoid extra reflows
   */
  getToolTipBoundingClientRects(): Map<string, ClientRect> {
    const boundingClientRects = new Map<string, ClientRect>();
    this.datasetToolTipArray.forEach((datasetNode) => {
      const element = document.getElementById(datasetNode.datasetId);
      if (element != null) {
        const rect = element.getBoundingClientRect();

        boundingClientRects.set(datasetNode.datasetId, rect);
      }
    });
    return boundingClientRects;
  }

  setCurrentToolTipName(id: number, boundingClientRects: Map<string, ClientRect>): void {
    // First set the full name again
    this.datasetToolTipArray[id].dataNodeToolTip.text(this.datasetToolTipArray[id].datasetName);

    const curRect = boundingClientRects.get(this.datasetToolTipArray[id].datasetId);

    // checking the name
    for (let k = 0; k < this.datasetToolTipArray.length; k++) {
      const isNotSameDataset = this.datasetToolTipArray[id].datasetId !== this.datasetToolTipArray[k].datasetId;
      const isInSearch = this.filter != null && this.filter.has(this.datasetToolTipArray[k].datasetId);
      const isSelected =
        this.selectedDatasets.filter((dataset) => dataset.datasetId === this.datasetToolTipArray[k].datasetId).length >
        0;
      if (isNotSameDataset && (isSelected || isInSearch)) {
        const rectB = boundingClientRects.get(this.datasetToolTipArray[k].datasetId);

        if (this.workflowGraphService.isOverLapping(curRect, rectB)) {
          this.datasetToolTipArray[id].dataNodeToolTip.text(
            this.datasetToolTipArray[id].datasetName.split(".")[0].slice(0, 5) + "...",
          );
        }
      }
    }
  }

  /**
   *  Search criteria:
   *
   *  Tool exists:
   *
   *  1) module, category, tool
   *  2) module, tool
   *  3) category, tool
   *
   *  Tool doesn't exist any more:
   *
   *  4) module, category
   *  5) category    ( maybe go with gray instead of this?)
   *
   *
   * @param dataset
   * @param sourceJob
   * @param datasetsMap
   * @param modulesMap
   * @returns
   */
  private getDatasetColor(dataset: Dataset, sourceJob: Job, modulesMap: Map<string, Module>): string {
    if (dataset?.sourceJob == null) {
      return null;
    }

    const module = modulesMap.get(sourceJob.module);
    if (module) {
      // module match, search for exact category
      const category: Category = module.categoriesMap.get(sourceJob.toolCategory);
      if (category != null && this.toolsService.categoryContainsToolId(category, sourceJob.toolId)) {
        // exact module, category, tool match
        return category.color;
      }

      // module match, search the tool from all the categories in that module
      const matchingCategory: Category = module.categories.find((otherCategory) =>
        this.toolsService.categoryContainsToolId(otherCategory, sourceJob.toolId),
      );
      if (matchingCategory != null) {
        // found same module, other category
        return matchingCategory.color;
      }
    }

    // search other modules for tool
    const otherModules: Module[] = Array.from(modulesMap.values()).filter(
      (module2) => module2.moduleId !== sourceJob.module,
    );
    const categoryWithTool: Category = otherModules
      .flatMap((mod) => mod.categories)
      .find((cat) => this.toolsService.categoryContainsToolId(cat, sourceJob.toolId));
    if (categoryWithTool != null) {
      // found tool from other module
      return categoryWithTool.color;
    }

    // tool not found, search for module and category match
    if (module) {
      // module match, search for exact category
      const category: Category = module.categoriesMap.get(sourceJob.toolCategory);
      if (category != null) {
        // found module and category (no tool)
        return category.color;
      }
    }

    // tool and module not found, search for category only
    const categoryWithTool2: Category = otherModules
      .flatMap((mod) => mod.categories)
      .find((cat) => cat.name === sourceJob.toolCategory);
    if (categoryWithTool2 != null) {
      // found tool from other module
      return categoryWithTool2.color;
    }

    return null;
  }

  private getPhenodataX(datasetNode: DatasetNode): number {
    return datasetNode.x + this.nodeWidth + this.xMargin + (this.nodeWidth - this.nodeHeight) / 2;

    // for icon
    // return datasetNode.x + this.nodeWidth + this.phenodataRadius - 2;
  }

  private getPhenodataY(datasetNode: DatasetNode): number {
    return datasetNode.y;

    // for icon
    // return datasetNode.y + this.nodeHeight / 2 + this.fontSize / 4 + 3;
  }

  private getPhenodataCaptionX(datasetNode: DatasetNode): number {
    return this.getPhenodataX(datasetNode) + this.nodeHeight / 2;
  }

  private getPhenodataCaptionY(datasetNode: DatasetNode): number {
    return this.getPhenodataY(datasetNode) + this.nodeHeight / 2 + this.fontSize / 4;
  }

  private getPhenodataLinkSourceX(datasetNode: DatasetNode): number {
    return datasetNode.x + this.nodeWidth;
  }

  private getPhenodataLinkTargetX(datasetNode: DatasetNode): number {
    return this.getPhenodataX(datasetNode);
  }

  private getPhenodataLinkY(datasetNode: DatasetNode): number {
    return this.getPhenodataY(datasetNode) + this.nodeHeight / 2;
  }

  private getPhenodataWarningX(datasetNode: DatasetNode): number {
    return this.getPhenodataCaptionX(datasetNode) + 14;
  }

  private getPhenodataWarningY(datasetNode: DatasetNode): number {
    return this.getPhenodataCaptionY(datasetNode) + 10;
  }

  private isDatasetNode(object: Node): object is DatasetNode {
    return "dataset" in object;
  }

  private initContextMenuItems() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    this.renameMenuItem = {
      title: "Rename&hellip;",
      action(d): void {
        const dataset = clone(d.dataset);
        self.dialogModalService
          .openStringModal("Rename file", "File name", dataset.name, "Rename")
          .pipe(
            mergeMap((name) => {
              dataset.name = name;
              return self.sessionDataService.updateDataset(dataset);
            }),
          )
          .subscribe({
            error: (err) => self.restErrorService.showError("Rename file failed", err),
          });
      },
      disabled: false, // optional, defaults to false
    };

    this.convertMenuItem = {
      title: "Convert to Chipster format&hellip;",
      action(d): void {
        self.datasetModalService.openWrangleModal(d.dataset, self.sessionData());
      },
      disabled: false, // optional, defaults to false
    };

    this.deleteMenuItem = {
      title(_d): string {
        // Use pending selection if available (context menu about to open), otherwise use current selection
        const datasets = self.pendingContextMenuSelection || self.selectionService.selectedDatasets;
        const count = datasets.length;
        if (count > 1) {
          return "Delete " + count + " files";
        }
        return "Delete";
      },
      action(d): void {
        let datasets = self.selectionService.selectedDatasets;

        // context menu can be opened for one dataset also without selection
        if (datasets.length === 0) {
          datasets = [d.dataset];
        }

        self.sessionDataService.openDeleteFilesConfirm(datasets);
      },
    };

    this.groupsMenuItem = {
      title: "Define samples&hellip;",
      action(): void {
        self.datasetModalService.openGroupsModal(self.selectedDatasets, self.sessionData());
      },
    };

    this.showJobMenuItem = {
      title: "Show job",
      action(_d): void {
        self.datasetContextMenuService.showJob(self.selectedDatasetSourceJob, self.tools(), self.sessionData());
      },
      disabled(): boolean {
        return self.selectedDatasetSourceJob == null;
      },
    };

    this.selectChildrenMenuItem = {
      title: "Select descendants",
      action(): void {
        const children = self.getSessionDataService.getChildren(self.selectionService.selectedDatasets);
        self.selectionHandlerService.setDatasetSelection(children);
      },
    };

    this.copySelectedToNewSessionMenuItem = {
      title: "Copy to new session&hellip;",
      action(d): void {
        let datasets = self.selectionService.selectedDatasets;

        // context menu can be opened for one dataset also without selection
        if (datasets.length === 0) {
          datasets = [d.dataset];
        }

        self.datasetModalService.openCopySelectionToNewSessionModal(datasets, self.sessionData());
      },
    };

    this.copySelectedToExistingSessionMenuItem = {
      title: "Copy to existing session&hellip;",
      action(d): void {
        let datasets = self.selectionService.selectedDatasets;

        // context menu can be opened for one dataset also without selection
        if (datasets.length === 0) {
          datasets = [d.dataset];
        }

        self.datasetModalService.openCopySelectionToExistingSessionModal(datasets, self.sessionData());
      },
    };

    this.exportMenuItem = {
      title: "Export",
      action(d): void {
        self.sessionDataService.exportDatasets([d.dataset]);
      },
    };

    this.historyMenuItem = {
      title: "History&hellip;",
      action(d): void {
        self.datasetModalService.openDatasetHistoryModal(d.dataset, self.sessionData(), self.tools());
      },
    };

    const resolveDatasetsForLabelMenu = (d: any): Dataset[] => {
      let datasets = self.selectionService.selectedDatasets;
      if ((!datasets || datasets.length === 0) && d) {
        datasets = [d.dataset];
      }
      return datasets ?? [];
    };

    this.labelsMenuItem = {
      title: "Labels",
      children(d: any): any[] {
        const datasets = resolveDatasetsForLabelMenu(d);
        const items: any[] = [];
        const labelItems = self.labelsContextMenuService.buildItems(datasets, self.sessionData());
        if (labelItems.length > 0) {
          for (const item of labelItems) {
            items.push({
              title: item.displayHtml,
              action(dd: any): void {
                self.labelsContextMenuService
                  .toggleLabel(resolveDatasetsForLabelMenu(dd), item.label, self.sessionData())
                  .subscribe();
              },
            });
          }
          items.push({ divider: true });
        }
        items.push({
          title: "Edit labels&hellip;",
          action(dd: any): void {
            self.datasetModalService.openLabelsModal(resolveDatasetsForLabelMenu(dd), self.sessionData());
          },
        });
        return items;
      },
    };

    this.dividerMenuItem = {
      divider: true,
    };
  }
}

export class Dimension {
  width: number;
  height: number;
}
