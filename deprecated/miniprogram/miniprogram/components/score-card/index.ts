import { EndRecord } from '../../types/scoring';
import { getRingBadgeClass } from '../../utils/format';

interface DisplayArrow {
  arrowNo: number;
  label: string;
  badgeClass: string;
  isActive: boolean;
}

interface DisplayEnd {
  endNo: number;
  endTotal: number;
  cumulativeTotal: number;
  arrows: DisplayArrow[];
}

Component({
  properties: {
    endsData: {
      type: Array,
      value: [] as EndRecord[],
    },
    totalEnds: {
      type: Number,
      value: 6,
    },
    arrowsPerEnd: {
      type: Number,
      value: 6,
    },
    activeEndNo: {
      type: Number,
      value: 1,
    },
    activeArrowNo: {
      type: Number,
      value: 1,
    },
    readonly: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    rows: [] as DisplayEnd[],
    arrowHeaders: [] as number[],
  },

  observers: {
    'endsData, totalEnds, arrowsPerEnd, activeEndNo, activeArrowNo, readonly'() {
      this.rebuildTable();
    },
  },

  methods: {
    rebuildTable() {
      const endsData = (this.properties.endsData || []) as EndRecord[];
      const totalEnds = this.properties.totalEnds || 1;
      const arrowsPerEnd = this.properties.arrowsPerEnd || 1;
      const activeEndNo = this.properties.activeEndNo;
      const activeArrowNo = this.properties.activeArrowNo;
      const readonly = this.properties.readonly;

      const endMap = new Map<number, EndRecord>();
      endsData.forEach((e) => endMap.set(e.end_no, e));

      const arrowHeaders: number[] = [];
      for (let a = 1; a <= arrowsPerEnd; a++) {
        arrowHeaders.push(a);
      }

      const rows: DisplayEnd[] = [];
      let runningTotal = 0;

      for (let endNo = 1; endNo <= totalEnds; endNo++) {
        const endRec = endMap.get(endNo);
        const arrowMap = new Map<number, string>();
        if (endRec && Array.isArray(endRec.arrows)) {
          endRec.arrows.forEach((a) => {
            if (a.label) {
              arrowMap.set(a.arrow_no, a.label);
            }
          });
        }

        const endTotal = endRec ? endRec.end_total || 0 : 0;
        runningTotal += endTotal;

        const arrows: DisplayArrow[] = [];
        for (let arrowNo = 1; arrowNo <= arrowsPerEnd; arrowNo++) {
          const label = arrowMap.get(arrowNo) || '';
          arrows.push({
            arrowNo,
            label,
            badgeClass: getRingBadgeClass(label),
            isActive: !readonly && endNo === activeEndNo && arrowNo === activeArrowNo,
          });
        }

        rows.push({
          endNo,
          endTotal,
          cumulativeTotal: runningTotal,
          arrows,
        });
      }

      this.setData({ rows, arrowHeaders });
    },

    onSelectCell(e: WechatMiniprogram.TouchEvent) {
      if (this.properties.readonly) return;
      const endNo = Number(e.currentTarget.dataset.end);
      const arrowNo = Number(e.currentTarget.dataset.arrow);
      if (endNo && arrowNo) {
        this.triggerEvent('select', { endNo, arrowNo });
      }
    },
  },
});
