import BizError from '../error/biz-error';
import app from '../hono/hono';
import emailService from '../service/email-service';
import result from '../model/result';

app.get('/allEmail/list', async (c) => {
	const data = await emailService.allList(c, c.req.query());
	return c.json(result.ok(data));
})

app.delete('/allEmail/delete', async (c) => {
	const list = await emailService.physicsDelete(c, c.req.query());
	return c.json(result.ok(list));
})

app.delete('/allEmail/batchDelete', async (c) => {
	await emailService.batchDelete(c, c.req.query());
	return c.json(result.ok());
})

app.get('/allEmail/latest', async (c) => {
	const list = await emailService.allEmailLatest(c, c.req.query());
	return c.json(result.ok(list));
})

app.put('/allEmail/read', async (c) => {
	await emailService.readAll(c, await c.req.json());
	return c.json(result.ok());
});

app.post('/allEmail/clear', async (c) => {
    if (c.get('user').email !== c.env.admin) {
        throw new BizError('仅管理员可以清空全部邮件', 403);
    }
    const body = await c.req.json();
    if (body.confirmation !== '清空全部邮件') {
        throw new BizError('请输入完整确认文字', 400);
    }
    const results = await c.env.db.batch([
        c.env.db.prepare('DELETE FROM star'),
        c.env.db.prepare('DELETE FROM attachments'),
        c.env.db.prepare('DELETE FROM email')
    ]);
    return c.json(result.ok({ deleted: results[2].meta.changes }));
});
