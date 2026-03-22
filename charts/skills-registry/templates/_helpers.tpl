{{/*
Expand the name of the chart.
*/}}
{{- define "skills-registry.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
Truncate at 63 chars because some Kubernetes name fields are limited to this.
If fullnameOverride is set, use it directly.
*/}}
{{- define "skills-registry.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart label value (name-version).
*/}}
{{- define "skills-registry.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels applied to every resource.
*/}}
{{- define "skills-registry.labels" -}}
helm.sh/chart: {{ include "skills-registry.chart" . }}
{{ include "skills-registry.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels (used in Deployment selector and Service selector).
*/}}
{{- define "skills-registry.selectorLabels" -}}
app.kubernetes.io/name: {{ include "skills-registry.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
ServiceAccount name.
*/}}
{{- define "skills-registry.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "skills-registry.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Name of the Secret that holds REGISTRY_TOKEN.
Uses existingSecret if provided, otherwise the chart-managed Secret.
*/}}
{{- define "skills-registry.secretName" -}}
{{- if .Values.auth.existingSecret }}
{{- .Values.auth.existingSecret }}
{{- else }}
{{- printf "%s-auth" (include "skills-registry.fullname" .) }}
{{- end }}
{{- end }}

{{/*
Key inside the Secret that holds REGISTRY_TOKEN.
*/}}
{{- define "skills-registry.secretKey" -}}
{{- if .Values.auth.existingSecret -}}
{{ .Values.auth.existingSecretKey }}
{{- else -}}
REGISTRY_TOKEN
{{- end -}}
{{- end }}

{{/*
Name of the PVC for skill storage.
Uses existingClaim if provided, otherwise the chart-managed PVC.
*/}}
{{- define "skills-registry.pvcName" -}}
{{- if .Values.persistence.existingClaim }}
{{- .Values.persistence.existingClaim }}
{{- else }}
{{- printf "%s-storage" (include "skills-registry.fullname" .) }}
{{- end }}
{{- end }}
