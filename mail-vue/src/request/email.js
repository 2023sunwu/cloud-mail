import http from '@/axios/index.js';
import { mailBatches } from './mail-batches.js';

export function emailList(accountId, allReceive, emailId, timeSort, size, type, paginated = false, keyword = '') {
    return http.get('/email/list', {params: {accountId, allReceive, emailId, timeSort, size, type, paginated: paginated ? 1 : 0, keyword}})
}

export function emailDelete(emailIds) {
    return mailBatches(emailIds, 80, ids => http.delete('/email/delete?emailIds=' + ids))
}

export function emailLatest(emailId, accountId, allReceive) {
    return http.get('/email/latest', {params: {emailId, accountId, allReceive}, noMsg: true, timeout: 35 * 1000})
}

export function emailRead(emailIds) {
    return mailBatches(emailIds, 80, ids => http.put('/email/read', {emailIds: ids}))
}

export function emailSend(form,progress) {
    return http.post('/email/send', form,{
        onUploadProgress: (e) => {
            progress(e)
        },
        noMsg: true
    })
}
export function inboxClear(accountId, allReceive, confirmation, jobId) {
    return http.post('/email/clear', {accountId, allReceive, confirmation, jobId}, {timeout: 60000})
}
