import http from '@/axios/index.js';
import { mailBatches } from './mail-batches.js';

export function allEmailList(params) {
    return http.get('/allEmail/list', {params: {...params}})
}

export function allEmailDelete(emailIds) {
    return mailBatches(emailIds, 20, ids => http.delete('/allEmail/delete?emailIds=' + ids))
}

export function allEmailBatchDelete(params) {
    return http.delete('/allEmail/batchDelete', {params: params} )
}

export function allEmailLatest(emailId) {
    return http.get('/allEmail/latest', {params: {emailId}, noMsg: true, timeout: 35 * 1000})
}

export function allEmailRead(emailIds) {
    return mailBatches(emailIds, 80, ids => http.put('/allEmail/read', {emailIds: ids}))
}

export function allEmailClear(confirmation, jobId) {
    return http.post('/allEmail/clear', {confirmation, jobId}, {timeout: 60000})
}
