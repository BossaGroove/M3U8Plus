import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import winston from 'winston'
import { cleanOldLogLine, redactText } from './redact'

export const logDir = path.join(app.getPath('userData'), 'logs')

/**
 * Logs written before D21 was fixed can hold header values, keys and signed URLs: clean them once, before the
 * log files are opened again. A marker file in the log folder records that it's done.
 */
function cleanOldLogs(): void {
	const marker = path.join(logDir, '.redacted')
	if (fs.existsSync(marker)) return
	for (const name of ['all.log', 'error.log']) {
		const file = path.join(logDir, name)
		if (!fs.existsSync(file)) continue
		try {
			const text = fs.readFileSync(file, 'utf8')
			fs.writeFileSync(`${file}.tmp`, text.split('\n').map(cleanOldLogLine).join('\n'))
			fs.renameSync(`${file}.tmp`, file)
		} catch {
			// A log that can't be cleaned now is tried again at the next start (no marker).
			return
		}
	}
	try {
		fs.mkdirSync(logDir, { recursive: true })
		fs.writeFileSync(marker, '')
	} catch {
		// Tried again at the next start.
	}
}
cleanOldLogs()

export const logger = winston.createLogger({
	level: 'debug',
	format: winston.format.combine(
		winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
		// Every line goes through redactText: URLs keep their host and path, never query values (D21).
		winston.format.printf((info) =>
			redactText(
				`${String(info.timestamp)} ${info.level}: ${String(info.message)}` + (info.splat !== undefined ? String(info.splat) : ' ')
			)
		)
	),
	// TODO(bug D29): no size limit or rotation for the log files; debug level in packaged builds.
	transports: [
		new winston.transports.Console(),
		new winston.transports.File({ filename: path.join(logDir, 'error.log'), level: 'error' }),
		new winston.transports.File({ filename: path.join(logDir, 'all.log') })
	]
})
