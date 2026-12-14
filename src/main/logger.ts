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

/**
 * Log files have a size limit (D29: they grew forever): all.log is renamed all1.log at 5 MB (all2.log is the
 * oldest kept), error.log at 1 MB. Packaged builds log from info up; development builds include debug lines.
 */
const ALL_LOG_BYTES = 5 * 1024 * 1024
const ERROR_LOG_BYTES = 1024 * 1024

export const logger = winston.createLogger({
	level: app.isPackaged ? 'info' : 'debug',
	format: winston.format.combine(
		winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
		// Every line goes through redactText: URLs keep their host and path, never query values (D21).
		winston.format.printf((info) =>
			redactText(
				`${String(info.timestamp)} ${info.level}: ${String(info.message)}` + (info.splat !== undefined ? String(info.splat) : ' ')
			)
		)
	),
	transports: [
		new winston.transports.Console(),
		new winston.transports.File({ filename: path.join(logDir, 'error.log'), level: 'error', maxsize: ERROR_LOG_BYTES, maxFiles: 2, tailable: true }),
		new winston.transports.File({ filename: path.join(logDir, 'all.log'), maxsize: ALL_LOG_BYTES, maxFiles: 3, tailable: true })
	]
})
