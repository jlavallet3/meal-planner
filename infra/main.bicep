targetScope = 'resourceGroup'

@description('Azure region. Keep eastus2 unless the resource group moves.')
param location string = 'eastus2'

@description('Log Analytics workspace that stores Container Apps logs.')
param logAnalyticsName string = 'log-meal-planner'

@description('Shared Container Apps environment for development and production.')
param environmentName string = 'cae-meal-planner'

@description('Container App to create or update. Use ca-meal-planner-dev or ca-meal-planner-prod.')
param containerAppName string

@description('Image to run, tagged with the git commit SHA.')
param containerImage string

@description('True when the named Container App already exists. The workflow sets this so custom domains survive redeploys.')
param containerAppExists bool = false

@description('Keep Foundry off until a later issue provisions AI resources.')
param foundryEnabled string = 'false'

module logs 'modules/log-analytics.bicep' = {
  name: 'log-analytics'
  params: {
    location: location
    name: logAnalyticsName
  }
}

module environment 'modules/container-apps-environment.bicep' = {
  name: 'container-apps-environment'
  params: {
    location: location
    name: environmentName
    logAnalyticsCustomerId: logs.outputs.customerId
    logAnalyticsSharedKey: logs.outputs.sharedKey
  }
}

module app 'modules/container-app.bicep' = {
  name: 'container-app-${containerAppName}'
  params: {
    location: location
    name: containerAppName
    environmentId: environment.outputs.id
    containerImage: containerImage
    containerAppExists: containerAppExists
    foundryEnabled: foundryEnabled
  }
}

output environmentName string = environment.outputs.name
output environmentDefaultDomain string = environment.outputs.defaultDomain
output containerAppName string = app.outputs.name
output containerAppFqdn string = app.outputs.fqdn
output logAnalyticsName string = logs.outputs.name
