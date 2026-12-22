{{- define "pulse.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "pulse.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else if contains (include "pulse.name" .) .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name (include "pulse.name" .) | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{- define "pulse.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "pulse.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "pulse.selectorLabels" -}}
app.kubernetes.io/name: {{ include "pulse.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{- define "pulse.image" -}}
{{- printf "%s/%s:%s" .root.Values.image.registry .name (.root.Values.image.tag | default .root.Chart.AppVersion) }}
{{- end }}

{{- define "pulse.secretName" -}}
{{- .Values.secrets.existingSecret | default (printf "%s-secrets" (include "pulse.fullname" .)) }}
{{- end }}

{{- define "pulse.databaseUrl" -}}
{{- if .Values.postgresql.enabled }}
{{- printf "postgres://%s:%s@%s-postgresql:5432/%s" .Values.postgresql.username .Values.postgresql.password (include "pulse.fullname" .) .Values.postgresql.database }}
{{- else }}
{{- required "secrets.databaseUrl is required unless postgresql.enabled or secrets.existingSecret is set" .Values.secrets.databaseUrl }}
{{- end }}
{{- end }}

{{- define "pulse.redisUrl" -}}
{{- if .Values.redis.enabled }}
{{- printf "redis://%s-redis:6379" (include "pulse.fullname" .) }}
{{- else }}
{{- required "secrets.redisUrl is required unless redis.enabled or secrets.existingSecret is set" .Values.secrets.redisUrl }}
{{- end }}
{{- end }}

{{/* Environment shared by web, worker and the migration job. */}}
{{- define "pulse.env" -}}
- name: DATABASE_URL
  valueFrom: { secretKeyRef: { name: {{ include "pulse.secretName" . }}, key: DATABASE_URL } }
- name: REDIS_URL
  valueFrom: { secretKeyRef: { name: {{ include "pulse.secretName" . }}, key: REDIS_URL } }
- name: APP_VERSION
  value: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
{{- end }}
