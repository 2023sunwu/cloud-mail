import analysisDao from '../dao/analysis-dao';
import orm from '../entity/orm';
import email from '../entity/email';
import { desc, count, eq, and, ne, isNotNull } from 'drizzle-orm';
import { emailConst } from '../const/entity-const';
import kvConst from '../const/kv-const';
import dayjs from 'dayjs';
import { toUtc } from '../utils/date-uitil';
import { cachedRead } from '../utils/read-cache';
import BizError from '../error/biz-error';
const analysisService = {

	async echarts(c, params = {}) {
		let timeZone;
		try {
			timeZone = new Intl.DateTimeFormat('en', { timeZone: params.timeZone || 'UTC' }).resolvedOptions().timeZone;
		} catch {
			throw new BizError('Invalid time zone', 400);
		}
		if (!this.analysisCacheEnabled(c)) return this.queryEcharts(c, { timeZone });
		const ttl = Math.min(86400, Math.max(300, Number(c.env.analysis_cache_ttl) || 1800));
		const cacheKey = this.echartsCacheKey({ timeZone }) + ':' + toUtc().tz(timeZone).format('YYYY-MM-DD');
		const result = await cachedRead(c.env.kv, cacheKey,
			() => this.queryEcharts(c, { timeZone }), ttl);
		return { ...result.data, cache: {
			generatedAt: Math.min(result.generatedAt, result.data.statsGeneratedAt || result.generatedAt),
			stale: result.stale || result.data.statsStale === true, ttlSeconds: ttl
		} };
	},

	async queryEcharts(c, params) {

		const { timeZone } = params;

		let utcDate = toUtc().startOf('day');

		let localDate = utcDate.tz(timeZone);

		utcDate = dayjs(utcDate.format('YYYY-MM-DD HH:mm:ss'))

		localDate = dayjs(localDate.format('YYYY-MM-DD HH:mm:ss'))

		//获取时差
		const diffHours = localDate.diff(utcDate, 'hour',true);


		const summaryLoad = async () => {
			const [numberCount, nameRatio] = await Promise.all([
				analysisDao.numberCount(c),
				orm(c).select({ name: email.name, total: count() }).from(email)
					.where(and(eq(email.type, emailConst.type.RECEIVE), isNotNull(email.name), ne(email.name, 'noreply'), ne(email.name, '')))
					.groupBy(email.name).orderBy(desc(count())).limit(6)
			]);
			return { numberCount, nameRatio };
		};
		const historyLoad = async () => {
			const [userDayCountRaw, receiveDayCountRaw, sendDayCountRaw] = await Promise.all([
				analysisDao.userDayCount(c, diffHours),
				analysisDao.receiveDayCount(c, diffHours),
				analysisDao.sendDayCount(c, diffHours)
			]);
			return { userDayCountRaw, receiveDayCountRaw, sendDayCountRaw };
		};
		const historicalTtl = Math.min(86400, Math.max(1800, Number(c.env.analysis_history_cache_ttl) || 21600));
		const wrap = async load => ({ data: await load(), generatedAt: Date.now(), stale: false });
		const enabled = this.analysisCacheEnabled(c);
		const [summary, history, daySendTotalRaw] = await Promise.all([
			enabled ? cachedRead(c.env.kv, kvConst.ANALYSIS_ECHARTS + 'v3:summary', summaryLoad, historicalTtl) : wrap(summaryLoad),
			enabled ? cachedRead(c.env.kv, this.echartsCacheKey({ timeZone }) + ':history:' + toUtc().tz(timeZone).format('YYYY-MM-DD'), historyLoad, historicalTtl) : wrap(historyLoad),
			c.env.kv.get(kvConst.SEND_DAY_COUNT + dayjs().format('YYYY-MM-DD'))
		]);
		const { numberCount, nameRatio } = summary.data;
		const { userDayCountRaw, receiveDayCountRaw, sendDayCountRaw } = history.data;

		const userDayCount = this.filterEmptyDay(userDayCountRaw, timeZone);
		const receiveDayCount = this.filterEmptyDay(receiveDayCountRaw, timeZone);
		const sendDayCount = this.filterEmptyDay(sendDayCountRaw, timeZone);

		const daySendTotal = daySendTotalRaw || 0;

		return {
			statsGeneratedAt: Math.min(summary.generatedAt, history.generatedAt),
			statsStale: summary.stale || history.stale,
			numberCount,
			userDayCount,
			receiveRatio: {
				nameRatio
			},
			emailDayCount: {
				receiveDayCount,
				sendDayCount
			},
			daySendTotal: Number(daySendTotal)
		};
	},

	filterEmptyDay(data, timeZone) {
		const today = toUtc().tz(timeZone).subtract(1, 'day');
		const previousDays = Array.from({ length: 15 }, (_, i) => {
			return today.subtract(i, 'day').format('YYYY-MM-DD');
		}).reverse();

		return  previousDays.map(day => {
			const index = data.findIndex(item => item.date === day)
			const total = index > - 1 ? data[index].total : 0
			return {date: day,total}
		})

	},

	echartsCacheKey(params = {}) {
		return kvConst.ANALYSIS_ECHARTS + 'v3:' + encodeURIComponent(params.timeZone || 'UTC');
	},

	analysisCacheEnabled(c) {
		return c.env.analysis_cache !== false && c.env.analysis_cache !== 'false';
	}
}

export default  analysisService
